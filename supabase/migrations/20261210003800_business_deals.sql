-- ============================================================
-- Jigokubara-Gumi — Bisnis antar kelompok (0038)
--
-- Menu Bisnis mencatat pertukaran barang kategori Barang Haram
-- dengan kelompok lain. Satu transaksi punya dua arah:
--   keluar — barang yang kita serahkan
--   masuk  — barang yang kita terima
--
-- Contoh: 1.000 Pcs Paketan Singkong + 1.000 Pcs Paketan Borax
-- keluar, lalu 2.000 Pcs Paketan Jamur masuk.
--
-- Alur:
--   1. Anggota mengajukan transaksi (mitra, barang keluar/masuk).
--   2. Barang keluar langsung DICADANGKAN selama menunggu, agar
--      tidak dipakai order atau crafting lain.
--   3. Waka/Oyabun memverifikasi. Saat disetujui, stok keluar
--      dipotong dan stok masuk ditambahkan dalam satu transaksi.
--   4. Penolakan atau pembatalan melepas cadangan.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tipe
-- ------------------------------------------------------------
do $$
begin
  create type public.business_deal_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.business_direction as enum ('keluar', 'masuk');
exception
  when duplicate_object then null;
end
$$;

-- Jenis pergerakan stok baru. Ditulis di luar blok DO karena
-- ALTER TYPE ... ADD VALUE tidak boleh di dalam blok.
alter type public.stock_movement_type add value if not exists 'business_out';
alter type public.stock_movement_type add value if not exists 'business_in';

-- ------------------------------------------------------------
-- 2. Tabel
-- ------------------------------------------------------------
create table if not exists public.business_deals (
  id uuid primary key default gen_random_uuid(),
  partner_name text not null
    check (char_length(btrim(partner_name)) between 2 and 80),
  note text,
  status public.business_deal_status not null default 'menunggu',
  user_id uuid not null references public.profiles (id) on delete restrict,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_deals_user_idx
  on public.business_deals (user_id, created_at desc);

create index if not exists business_deals_status_idx
  on public.business_deals (status, created_at desc);

drop trigger if exists business_deals_set_updated_at on public.business_deals;
create trigger business_deals_set_updated_at
before update on public.business_deals
for each row execute function public.set_updated_at();

-- Snapshot nama, satuan, dan harga saat transaksi dibuat agar
-- riwayat tidak berubah ketika katalog diperbarui.
create table if not exists public.business_deal_items (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.business_deals (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null default 'pcs',
  direction public.business_direction not null,
  quantity integer not null check (quantity > 0),
  -- Harga per pcs saat transaksi dibuat (boleh kosong).
  unit_price numeric(14, 2)
    check (unit_price is null or unit_price >= 0),
  created_at timestamptz not null default now()
);

create index if not exists business_deal_items_deal_idx
  on public.business_deal_items (deal_id);

create index if not exists business_deal_items_item_idx
  on public.business_deal_items (item_id);

-- ------------------------------------------------------------
-- 3. Cadangan stok barang keluar
-- ------------------------------------------------------------
create or replace function public.business_reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(bi.quantity), 0)::integer
  from public.business_deal_items bi
  join public.business_deals bd on bd.id = bi.deal_id
  where bi.item_id = p_item_id
    and bi.direction = 'keluar'
    and bd.status = 'menunggu';
$$;

revoke all on function public.business_reserved_stock_of(uuid)
  from public, anon;
grant execute on function public.business_reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 4. reserved_stock_of — sertakan cadangan bisnis
--
-- Seluruh pemeriksaan ketersediaan (create_order, submit_crafting,
-- guard stok) memakai fungsi ini, sehingga cadangan bisnis ikut
-- dihitung tanpa mengubah satu per satu pemanggilnya.
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(q), 0)::integer
  from (
    -- Order barang biasa.
    select oi.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
      and oi.item_id = p_item_id
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select oi.quantity * bc.quantity as q
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc
      on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and bc.component_item_id = p_item_id
    union all
    -- Bisnis: barang keluar yang masih menunggu verifikasi.
    select bi.quantity as q
    from public.business_deal_items bi
    join public.business_deals bd on bd.id = bi.deal_id
    where bd.status = 'menunggu'
      and bi.direction = 'keluar'
      and bi.item_id = p_item_id
  ) reserved;
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 5. View stok — cadangan bisnis ikut mengurangi ketersediaan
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
  ) as is_bundle,
  i.bundle_kind
from public.items i
left join (
  select item_id, sum(quantity) as total
  from public.stock_movements
  group by item_id
) m on m.item_id = i.id
left join (
  select item_id, sum(quantity) as total
  from (
    -- Order barang biasa.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
    union all
    -- Bisnis: barang keluar yang masih menunggu.
    select bi.item_id, bi.quantity
    from public.business_deal_items bi
    join public.business_deals bd on bd.id = bi.deal_id
    where bd.status = 'menunggu'
      and bi.direction = 'keluar'
  ) expanded
  group by item_id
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

-- ------------------------------------------------------------
-- 6. submit_business_deal — anggota mengajukan transaksi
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

    -- Menu Bisnis khusus Barang Haram. Kategori dicocokkan tanpa
    -- memandang huruf besar/kecil agar tetap jalan bila nama diubah.
    if lower(btrim(v_item.category_name)) <> 'barang haram' then
      raise exception 'Menu Bisnis hanya untuk barang kategori Barang Haram.'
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

-- ------------------------------------------------------------
-- 7. decide_business_deal — ACC / tolak transaksi
-- ACC: barang keluar dipotong, barang masuk ditambahkan.
-- ------------------------------------------------------------
create or replace function public.decide_business_deal(
  p_deal_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deal public.business_deals;
  v_line record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat memproses transaksi bisnis.'
      using errcode = '42501';
  end if;

  if not public.has_permission('orders.review') then
    raise exception 'Kamu tidak memiliki izin menyetujui transaksi bisnis.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi bisnis ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deal.user_id = v_actor then
    raise exception 'Tidak dapat memproses transaksi sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_deal);

  if p_approve then
    -- Status berubah lebih dulu agar cadangan transaksi ini lepas
    -- sebelum stok fisik dipotong.
    update public.business_deals
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_deal_id;

    -- Barang keluar: potong stok.
    for v_line in
      select bi.item_id, bi.item_name, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'keluar'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_line.item_id;

      v_reserved := public.reserved_stock_of(v_line.item_id)
        + public.crafting_reserved_stock_of(v_line.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_line.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_line.item_name, greatest(v_available, 0), v_line.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_out',
        -v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis keluar ke ' || v_deal.partner_name
      );
    end loop;

    -- Barang masuk: tambah stok.
    for v_line in
      select bi.item_id, bi.quantity
      from public.business_deal_items bi
      where bi.deal_id = p_deal_id
        and bi.direction = 'masuk'
      order by bi.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_line.item_id
      for update;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_line.item_id,
        'business_in',
        v_line.quantity,
        p_deal_id,
        v_actor,
        'Bisnis masuk dari ' || v_deal.partner_name
      );
    end loop;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.business_deals
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deal_id;
  end if;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'business.approve' else 'business.reject' end,
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_business_deal(uuid, boolean, text)
  from public, anon;
grant execute on function public.decide_business_deal(uuid, boolean, text)
  to authenticated;

-- ------------------------------------------------------------
-- 8. cancel_business_deal — pemilik membatalkan
-- ------------------------------------------------------------
create or replace function public.cancel_business_deal(p_deal_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_deal public.business_deals;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_deal
  from public.business_deals
  where id = p_deal_id
  for update;

  if not found then
    raise exception 'Transaksi bisnis tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deal.user_id <> v_actor then
    raise exception 'Hanya pembuat transaksi yang dapat membatalkan.'
      using errcode = '42501';
  end if;

  if v_deal.status <> 'menunggu' then
    raise exception 'Transaksi ini sudah diproses dan tidak dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_deal);

  update public.business_deals
  set status = 'dibatalkan'
  where id = p_deal_id;

  select to_jsonb(bd) into v_after
  from public.business_deals bd
  where bd.id = p_deal_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'business.cancel',
    'business_deals',
    p_deal_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.cancel_business_deal(uuid) from public, anon;
grant execute on function public.cancel_business_deal(uuid) to authenticated;

-- ------------------------------------------------------------
-- 9. RLS
-- ------------------------------------------------------------
alter table public.business_deals enable row level security;
alter table public.business_deal_items enable row level security;

revoke all on public.business_deals from anon;
revoke all on public.business_deal_items from anon;

grant select on public.business_deals to authenticated;
grant select on public.business_deal_items to authenticated;

grant all privileges on public.business_deals to service_role;
grant all privileges on public.business_deal_items to service_role;

drop policy if exists "business_deals_select_own" on public.business_deals;
create policy "business_deals_select_own"
on public.business_deals for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "business_deals_select_review" on public.business_deals;
create policy "business_deals_select_review"
on public.business_deals for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "business_deal_items_select" on public.business_deal_items;
create policy "business_deal_items_select"
on public.business_deal_items for select
to authenticated
using (
  exists (
    select 1
    from public.business_deals bd
    where bd.id = business_deal_items.deal_id
      and (
        bd.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

notify pgrst, 'reload schema';
