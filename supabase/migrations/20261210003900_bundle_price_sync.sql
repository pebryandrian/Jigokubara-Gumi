-- ============================================================
-- Jigokubara-Gumi — Sinkronisasi Harga Paket Withdraw
-- 0039: harga paket dihitung ulang saat harga komponen berubah
--
-- Migrasi 0034 menghitung harga paket sekali saja. Akibatnya, bila
-- harga komponen yang tadinya kosong (mis. Peluru 9mm) baru diisi
-- kemudian, PAKET SMG MK2 dan FULL SET tetap tanpa harga dan tidak
-- bisa di-withdraw.
--
-- Migrasi ini menjadikan harga komponen sebagai satu-satunya sumber
-- kebenaran untuk paket withdraw:
--
--   * Fungsi `recompute_bundle_prices()` menghitung ulang harga
--     seluruh paket withdraw dari komponennya.
--   * Trigger pada `items` dan `item_bundle_contents` memanggilnya
--     otomatis ketika harga komponen atau isi paket berubah.
--   * Bila ada komponen tanpa harga, harga paket dikosongkan agar
--     withdraw ditolak dengan pesan yang jelas, bukan memakai angka
--     lama yang sudah tidak berlaku.
--
-- Perubahan perilaku: harga paket withdraw tidak lagi dapat diubah
-- manual lewat Kelola Barang — nilai yang diisi akan ditimpa pada
-- perubahan komponen berikutnya. Untuk mengubah harga paket, ubah
-- harga komponennya.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Hitung ulang harga paket withdraw
--    p_bundle_ids = null berarti seluruh paket withdraw.
-- ------------------------------------------------------------
create or replace function public.recompute_bundle_prices(
  p_bundle_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer := 0;
begin
  with totals as (
    select
      bc.bundle_item_id,
      case
        when bool_and(c.sell_price is not null)
          then round(
            sum(c.sell_price * bc.quantity / public.item_pack_size(c.pack_contents)),
            2
          )
        else null
      end as total_bersih,
      case
        when bool_and(c.sell_price_kotor is not null)
          then round(
            sum(c.sell_price_kotor * bc.quantity / public.item_pack_size(c.pack_contents)),
            2
          )
        else null
      end as total_kotor
    from public.item_bundle_contents bc
    join public.items c on c.id = bc.component_item_id
    where p_bundle_ids is null
       or bc.bundle_item_id = any (p_bundle_ids)
    group by bc.bundle_item_id
  )
  update public.items i
  set sell_price = t.total_bersih,
      sell_price_kotor = t.total_kotor
  from totals t
  where i.id = t.bundle_item_id
    and i.bundle_kind = 'withdraw'
    and (
      i.sell_price is distinct from t.total_bersih
      or i.sell_price_kotor is distinct from t.total_kotor
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.recompute_bundle_prices(uuid[]) from public, anon;
grant execute on function public.recompute_bundle_prices(uuid[]) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Trigger: harga komponen berubah
--    Paket withdraw sendiri dilewati agar tidak memicu perulangan.
-- ------------------------------------------------------------
create or replace function public.sync_bundle_price_from_component()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
begin
  -- Paket withdraw tidak pernah menjadi komponen paket lain. Keluar lebih
  -- awal mencegah perulangan saat fungsi ini sendiri menulis harga paket.
  if new.bundle_kind = 'withdraw' then
    return null;
  end if;

  select array_agg(distinct bc.bundle_item_id)
  into v_ids
  from public.item_bundle_contents bc
  join public.items b on b.id = bc.bundle_item_id
  where bc.component_item_id = new.id
    and b.bundle_kind = 'withdraw';

  if v_ids is not null then
    perform public.recompute_bundle_prices(v_ids);
  end if;

  return null;
end;
$$;

drop trigger if exists items_sync_bundle_price on public.items;
create trigger items_sync_bundle_price
after update of sell_price, sell_price_kotor on public.items
for each row execute function public.sync_bundle_price_from_component();

-- ------------------------------------------------------------
-- 3. Trigger: isi paket berubah (tambah/ubah/hapus komponen)
-- ------------------------------------------------------------
create or replace function public.sync_bundle_price_from_contents()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recompute_bundle_prices(array[old.bundle_item_id]);
  else
    perform public.recompute_bundle_prices(array[new.bundle_item_id]);
  end if;

  return null;
end;
$$;

drop trigger if exists bundle_contents_sync_price on public.item_bundle_contents;
create trigger bundle_contents_sync_price
after insert or update or delete on public.item_bundle_contents
for each row execute function public.sync_bundle_price_from_contents();

-- ------------------------------------------------------------
-- 4. Hitung ulang seluruh paket sekarang
-- ------------------------------------------------------------
select public.recompute_bundle_prices(null);

notify pgrst, 'reload schema';
