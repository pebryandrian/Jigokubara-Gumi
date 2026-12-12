-- ============================================================
-- Jigokubara-Gumi — Cakupan barang menu Bisnis (0041)
--
-- Sebelumnya seluruh kategori Barang Haram boleh dipakai, termasuk
-- Rolex dan bahan mentah. Yang sebenarnya dipertukarkan dengan
-- kelompok lain hanya tiga paketan olahan plus perlengkapan
-- Prepare dan Attachment.
--
-- Aturan baru:
--   Paketan Jamur, Paketan Singkong, Paketan Borax  (Barang Haram)
--   seluruh barang kategori Prepare                  (senjata, amunisi, vest)
--   seluruh barang kategori Attachment               (aksesori senjata)
--
-- Rolex dan bahan mentah Barang Haram tidak lagi muncul di pemilih
-- maupun diterima RPC.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. business_item_allowed — satu sumber kebenaran cakupan barang
--
-- Dipakai RPC dan bisa diuji langsung. Kategori dan nama dicocokkan
-- tanpa memandang huruf besar/kecil agar tetap jalan bila penulisan
-- di katalog berbeda.
-- ------------------------------------------------------------
create or replace function public.business_item_allowed(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = p_item_id
      and i.is_active
      and (
        -- Seluruh perlengkapan Prepare dan Attachment.
        lower(btrim(c.name)) in ('prepare', 'attachment')
        -- Tiga paketan olahan Barang Haram.
        or (
          lower(btrim(c.name)) = 'barang haram'
          and lower(btrim(i.name)) in (
            'paketan jamur', 'paketan singkong', 'paketan borax'
          )
        )
      )
  );
$$;

revoke all on function public.business_item_allowed(uuid) from public, anon;
grant execute on function public.business_item_allowed(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 2. submit_business_deal — memakai cakupan baru
-- ------------------------------------------------------------
create or replace function public.submit_business_deal(
  p_partner_name text,
  p_out jsonb,
  p_in jsonb,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_partner text := btrim(coalesce(p_partner_name, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_out jsonb := coalesce(p_out, '[]'::jsonb);
  v_in jsonb := coalesce(p_in, '[]'::jsonb);
  v_deal_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_price numeric(14, 2);
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mencatat transaksi bisnis.'
      using errcode = '42501';
  end if;

  if char_length(v_partner) < 2 or char_length(v_partner) > 80 then
    raise exception 'Nama kelompok mitra harus 2–80 karakter.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_out) <> 'array' or jsonb_typeof(v_in) <> 'array' then
    raise exception 'Daftar barang tidak valid.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) + jsonb_array_length(v_in) = 0 then
    raise exception 'Isi minimal satu barang keluar atau masuk.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(v_out) > 20 or jsonb_array_length(v_in) > 20 then
    raise exception 'Satu transaksi maksimal 20 jenis barang per arah.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      'keluar'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_out) as entry
    group by 1
    union all
    select
      (entry ->> 'item_id')::uuid as item_id,
      'masuk'::public.business_direction as direction,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(v_in) as entry
    group by 1
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada transaksi tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 999999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang agar dua transaksi serentak tidak mengambil
    -- stok yang sama.
    select
      i.id, i.name, i.unit, i.is_active, i.pack_contents,
      i.deposit_price, i.sell_price, i.sell_price_kotor,
      c.name as category_name
    into v_item
    from public.items i
    join public.categories c on c.id = i.category_id
    where i.id = v_row.item_id
    for update of i;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sedang tidak aktif.', v_item.name
        using errcode = '22023';
    end if;

    -- Cakupan menu Bisnis: tiga paketan olahan + seluruh Prepare
    -- dan Attachment.
    if not public.business_item_allowed(v_item.id) then
      raise exception 'Menu Bisnis hanya untuk Paketan Jamur, Paketan Singkong, Paketan Borax, serta barang Prepare dan Attachment.'
        using errcode = '22023';
    end if;

    -- Paket tidak punya stok sendiri: stoknya milik komponen. Memilih paket
    -- akan membuat stok hantu, jadi arahkan ke komponennya.
    if exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_item.id
    ) then
      raise exception 'Paket "%" tidak punya stok sendiri. Pilih barang komponennya.',
        v_item.name
        using errcode = '22023';
    end if;

    -- Harga per pcs saat ini, dipakai sebagai pembanding nilai barter.
    v_price := null;
    if coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor) is not null then
      v_price := round(
        coalesce(v_item.deposit_price, v_item.sell_price, v_item.sell_price_kotor)
          / public.item_pack_size(v_item.pack_contents),
        2
      );
    end if;

    if v_row.direction = 'keluar' then
      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_row.item_id;

      v_reserved := public.reserved_stock_of(v_row.item_id)
        + public.crafting_reserved_stock_of(v_row.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_row.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.name, greatest(v_available, 0), v_row.quantity
          using errcode = '23514';
      end if;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit,
      'direction', v_row.direction,
      'quantity', v_row.quantity,
      'unit_price', v_price
    );
  end loop;

  insert into public.business_deals (partner_name, note, user_id)
  values (v_partner, v_note, v_actor)
  returning id into v_deal_id;

  insert into public.business_deal_items (
    deal_id, item_id, item_name, unit, direction, quantity, unit_price
  )
  select
    v_deal_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'direction')::public.business_direction,
    (line ->> 'quantity')::integer,
    nullif(line ->> 'unit_price', '')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.submit',
    'business_deals',
    v_deal_id,
    null,
    jsonb_build_object(
      'partner_name', v_partner,
      'note', v_note,
      'status', 'menunggu',
      'items', v_lines
    )
  );

  return v_deal_id;
end;
$$;

revoke all on function public.submit_business_deal(text, jsonb, jsonb, text)
  from public, anon;
grant execute on function public.submit_business_deal(text, jsonb, jsonb, text)
  to authenticated;

notify pgrst, 'reload schema';
