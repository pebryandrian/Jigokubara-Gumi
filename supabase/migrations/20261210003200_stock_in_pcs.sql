-- ============================================================
-- Jigokubara-Gumi — Stok dalam Pcs
-- 0032: seluruh jumlah stok disimpan dan ditampilkan dalam Pcs.
--
-- Aturan baru:
--   * Jumlah barang (stok, order, setoran, crafting) selalu Pcs.
--   * `items.unit` hanya menentukan satuan HARGA:
--       - 'paket' → harga berlaku per paket (mis. Rp15.000 / 100 pcs)
--       - 'pcs'   → harga per pcs
--       - 'clip'  → harga per clip (mis. Rp70.000 / 50 pcs)
--   * `pack_size` = jumlah pcs per satuan harga (dari `pack_contents`).
--   * Nilai uang dihitung proporsional:
--       nilai = harga_per_satuan × jumlah_pcs / pack_size
--     sehingga 250 pcs dari paket isi 100 = 2,5 × harga paket.
--
-- Konversi data lama hanya dilakukan sekali (ditandai di
-- organization_settings) agar aman dijalankan berulang.
-- Bahan resep crafting TIDAK dikonversi: angkanya memang sudah
-- ditulis dalam pcs (mis. 420 Kaca), bukan paket.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Helper: jumlah pcs per satuan harga
-- ------------------------------------------------------------
create or replace function public.item_pack_size(p_pack_contents text)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then greatest((substring(p_pack_contents from '[0-9]+'))::integer, 1)
    else 1
  end;
$$;

revoke all on function public.item_pack_size(text) from public, anon;
grant execute on function public.item_pack_size(text) to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Konversi data lama dari satuan (paket/clip) ke pcs
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1
    from public.organization_settings
    where key = 'stock_unit_pcs_v1'
      and value = 'true'::jsonb
  ) then
    raise notice 'Konversi stok ke pcs sudah pernah dijalankan; dilewati.';
    return;
  end if;

  -- Riwayat stok dan setoran dilindungi trigger insert-only.
  -- Dibuka sementara hanya untuk konversi ini, lalu ditutup lagi.
  alter table public.stock_movements
    disable trigger stock_movements_block_update;
  alter table public.deposits
    disable trigger deposits_protect;

  update public.stock_movements m
  set quantity = m.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = m.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Order: jumlah menjadi pcs; harga & subtotal snapshot tetap,
  -- karena subtotal lama = harga_paket × jumlah_paket.
  update public.order_items oi
  set quantity = oi.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = oi.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Setoran: jumlah menjadi pcs; unit_price tetap per paket dan
  -- value tetap, sehingga nilai pendapatan tidak berubah.
  update public.deposits d
  set quantity = d.quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = d.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Target setoran wajib ikut menjadi pcs.
  update public.deposit_rules dr
  set target_quantity =
    dr.target_quantity * public.item_pack_size(i.pack_contents)
  from public.items i
  where i.id = dr.item_id
    and public.item_pack_size(i.pack_contents) > 1;

  -- Ambang stok minimum ikut menjadi pcs.
  update public.items i
  set min_stock = i.min_stock * public.item_pack_size(i.pack_contents)
  where public.item_pack_size(i.pack_contents) > 1;

  alter table public.stock_movements
    enable trigger stock_movements_block_update;
  alter table public.deposits
    enable trigger deposits_protect;

  insert into public.organization_settings (key, value)
  values ('stock_unit_pcs_v1', 'true'::jsonb)
  on conflict (key) do update
  set value = excluded.value,
      updated_at = now();
end $$;

-- ------------------------------------------------------------
-- 3. View stok: semua jumlah dalam pcs
-- ------------------------------------------------------------
drop view if exists public.item_stock;
create view public.item_stock
with (security_invoker = true) as
select
  i.id,
  i.category_id,
  i.name,
  i.subcategory,
  i.unit,
  i.pack_contents,
  i.sell_price,
  i.sell_price_kotor,
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_sellable,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(m.total, 0)::integer as physical_stock,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_stock,
  public.item_pack_size(i.pack_contents) as pack_size,
  -- Kolom *_pcs dipertahankan untuk kompatibilitas; kini sama
  -- dengan stok karena satuannya memang sudah pcs.
  coalesce(m.total, 0)::integer as physical_pcs,
  (coalesce(r.total, 0) + coalesce(c.total, 0))::integer as reserved_pcs,
  (coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0))::integer
    as available_pcs,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0) <= 0
      then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)
        <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price) is null then null
    else round(
      coalesce(m.total, 0)::numeric
        / public.item_pack_size(i.pack_contents)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value,
  exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  ) as is_bundle
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select oi.item_id, sum(oi.quantity) as total
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where o.status = 'menunggu'
  group by oi.item_id
) r on r.item_id = i.id
left join (
  select cri.item_id, sum(cri.quantity) as total
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cr.status = 'menunggu'
  group by cri.item_id
) c on c.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

notify pgrst, 'reload schema';
