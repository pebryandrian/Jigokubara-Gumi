-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0026: Resep crafting, permintaan crafting, dan pemotongan stok
--
-- Alur:
--   * Waka/Oyabun menyusun resep: bahan + hasil per satu kali craft.
--   * Anggota mengirim permintaan crafting (menunggu persetujuan).
--     Bahan yang diminta langsung dicadangkan agar tidak dipakai
--     permintaan lain.
--   * Saat Waka menyetujui, bahan otomatis di-withdraw dari stok
--     brankas dan hasil crafting otomatis di-deposit ke brankas.
--     Keduanya tercatat sebagai pergerakan stok.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- Enum
-- ------------------------------------------------------------
do $$
begin
  create type public.crafting_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter type public.stock_movement_type add value if not exists 'crafting_withdraw';
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  alter type public.stock_movement_type add value if not exists 'crafting_deposit';
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Resep crafting
-- output_quantity = hasil per satu kali craft (satu batch).
-- ------------------------------------------------------------
create table if not exists public.crafting_recipes (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(btrim(name)) between 2 and 100),
  description text,
  output_item_id uuid not null references public.items (id) on delete restrict,
  output_quantity integer not null default 1 check (output_quantity > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists crafting_recipes_name_lower_unique
  on public.crafting_recipes (lower(btrim(name)));

create index if not exists crafting_recipes_active_idx
  on public.crafting_recipes (is_active, sort_order, name);

drop trigger if exists crafting_recipes_set_updated_at on public.crafting_recipes;
create trigger crafting_recipes_set_updated_at
before update on public.crafting_recipes
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Bahan resep (satu baris per barang)
-- ------------------------------------------------------------
create table if not exists public.crafting_recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.crafting_recipes (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (recipe_id, item_id)
);

create index if not exists crafting_recipe_ingredients_recipe_idx
  on public.crafting_recipe_ingredients (recipe_id);

create index if not exists crafting_recipe_ingredients_item_idx
  on public.crafting_recipe_ingredients (item_id);

-- ------------------------------------------------------------
-- Permintaan crafting
-- ------------------------------------------------------------
create table if not exists public.crafting_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  recipe_id uuid not null references public.crafting_recipes (id) on delete restrict,
  recipe_name text not null,
  output_item_id uuid not null references public.items (id) on delete restrict,
  output_item_name text not null,
  output_unit public.item_unit not null,
  output_quantity integer not null check (output_quantity > 0),
  batches integer not null check (batches > 0),
  status public.crafting_status not null default 'menunggu',
  note text,
  rejection_reason text,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists crafting_requests_user_idx
  on public.crafting_requests (user_id, created_at desc);

create index if not exists crafting_requests_status_idx
  on public.crafting_requests (status, created_at desc);

create index if not exists crafting_requests_recipe_idx
  on public.crafting_requests (recipe_id);

drop trigger if exists crafting_requests_set_updated_at on public.crafting_requests;
create trigger crafting_requests_set_updated_at
before update on public.crafting_requests
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Bahan permintaan (snapshot saat dikirim)
-- ------------------------------------------------------------
create table if not exists public.crafting_request_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.crafting_requests (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now()
);

create index if not exists crafting_request_items_request_idx
  on public.crafting_request_items (request_id);

create index if not exists crafting_request_items_item_idx
  on public.crafting_request_items (item_id);

-- ------------------------------------------------------------
-- Reservasi bahan: jumlah pada permintaan yang masih menunggu
-- ------------------------------------------------------------
create or replace function public.crafting_reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(cri.quantity), 0)::integer
  from public.crafting_request_items cri
  join public.crafting_requests cr on cr.id = cri.request_id
  where cri.item_id = p_item_id
    and cr.status = 'menunggu';
$$;

revoke all on function public.crafting_reserved_stock_of(uuid) from public, anon;
grant execute on function public.crafting_reserved_stock_of(uuid) to authenticated;

-- ------------------------------------------------------------
-- View stok: physical - reserved order - reserved crafting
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
  case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end as pack_size,
  (coalesce(m.total, 0) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as physical_pcs,
  ((coalesce(r.total, 0) + coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as reserved_pcs,
  ((coalesce(m.total, 0) - coalesce(r.total, 0) - coalesce(c.total, 0)) * case
    when i.pack_contents ~* '^[[:space:]]*[0-9]+[[:space:]]*pcs'
      then (substring(i.pack_contents from '[0-9]+'))::integer
    else 1
  end)::integer as available_pcs,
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
      coalesce(m.total, 0)
        * coalesce(i.sell_price, i.sell_price_kotor, i.deposit_price),
      2
    )
  end as stock_value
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

-- ------------------------------------------------------------
-- Guard stok: fisik tidak boleh negatif dan tidak boleh lebih
-- kecil dari stok yang dicadangkan (order + crafting).
-- ------------------------------------------------------------
create or replace function public.guard_stock_not_negative()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current integer;
  v_reserved integer;
  v_next integer;
begin
  perform 1
  from public.items
  where id = new.item_id
  for update;

  select coalesce(sum(m.quantity), 0)::integer
  into v_current
  from public.stock_movements m
  where m.item_id = new.item_id;

  v_next := v_current + new.quantity;

  if v_next < 0 then
    raise exception 'Stok tidak mencukupi: tersedia %, diminta %.',
      v_current, abs(new.quantity)
      using errcode = '23514';
  end if;

  v_reserved := public.reserved_stock_of(new.item_id)
    + public.crafting_reserved_stock_of(new.item_id);

  if v_next < v_reserved then
    raise exception 'Stok fisik (%) tidak boleh lebih kecil dari stok yang dicadangkan (%).',
      v_next, v_reserved
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- create_order — perbarui agar cadangan crafting ikut dihitung
-- Versi 0022 hanya mengurangi cadangan order. Tanpa perubahan ini,
-- withdraw baru bisa mengambil stok yang sedang dicadangkan untuk
-- permintaan crafting.
-- ------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_note text default null,
  p_proof_path text default null,
  p_payment_status text default 'lunas'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_currency public.currency_kind;
  v_price numeric(14, 2);
  v_total_bersih numeric(14, 2) := 0;
  v_total_kotor numeric(14, 2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric(14, 2);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof_path, '')), '');
  v_payment_text text :=
    coalesce(nullif(btrim(coalesce(p_payment_status, '')), ''), 'lunas');
  v_payment public.order_payment_status;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat membuat permintaan withdraw.'
      using errcode = '42501';
  end if;

  if v_payment_text not in ('lunas', 'hutang') then
    raise exception 'Status pembayaran tidak valid.'
      using errcode = '22023';
  end if;

  v_payment := v_payment_text::public.order_payment_status;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih minimal satu barang untuk di-withdraw.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) > 20 then
    raise exception 'Satu withdraw maksimal memuat 20 jenis barang.'
      using errcode = '22023';
  end if;

  if v_proof is not null and v_proof not like (v_actor::text || '/%') then
    raise exception 'Bukti tidak valid.'
      using errcode = '42501';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      nullif(btrim(coalesce(entry ->> 'currency', '')), '') as currency,
      sum((entry ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) as entry
    group by 1, 2
    order by 1, 2
  loop
    if v_row.item_id is null then
      raise exception 'Barang pada withdraw tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol.'
        using errcode = '22023';
    end if;

    if v_row.quantity > 9999 then
      raise exception 'Jumlah barang melebihi batas wajar.'
        using errcode = '22023';
    end if;

    -- Kunci baris barang: mencegah dua withdraw serentak mengambil stok sama.
    select
      i.id, i.name, i.unit, i.sell_price, i.sell_price_kotor,
      i.currency, i.is_active, i.is_sellable
    into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Barang tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    if not v_item.is_active then
      raise exception 'Barang "%" sudah tidak dijual.', v_item.name
        using errcode = '22023';
    end if;

    if not v_item.is_sellable then
      raise exception 'Barang "%" hanya untuk deposit dan tidak dapat di-withdraw.',
        v_item.name
        using errcode = '22023';
    end if;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_row.quantity then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, diminta %.',
        v_item.name, greatest(v_available, 0), v_row.quantity
        using errcode = '23514';
    end if;

    -- Tentukan mata uang: pilihan pengguna, atau yang harganya tersedia.
    if v_row.currency is null then
      if v_item.sell_price is not null then
        v_currency := 'bersih';
      elsif v_item.sell_price_kotor is not null then
        v_currency := 'kotor';
      else
        v_currency := v_item.currency;
      end if;
    else
      v_currency := v_row.currency::public.currency_kind;
    end if;

    v_price := case
      when v_currency = 'kotor' then v_item.sell_price_kotor
      else v_item.sell_price
    end;

    if v_price is null then
      raise exception 'Harga % "%" belum ditentukan.',
        case when v_currency = 'kotor' then 'Uang Merah' else 'Uang Putih' end,
        v_item.name
        using errcode = '22023';
    end if;

    v_subtotal := round(v_price * v_row.quantity, 2);

    if v_currency = 'kotor' then
      v_total_kotor := v_total_kotor + v_subtotal;
    else
      v_total_bersih := v_total_bersih + v_subtotal;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'unit', v_item.unit::text,
      'quantity', v_row.quantity,
      'price', v_price,
      'currency', v_currency::text,
      'subtotal', v_subtotal
    );
  end loop;

  insert into public.orders (
    user_id, status, total_bersih, total_kotor, note, proof_path, payment_status
  )
  values (
    v_actor, 'menunggu', v_total_bersih, v_total_kotor, v_note, v_proof, v_payment
  )
  returning id into v_order_id;

  insert into public.order_items (
    order_id, item_id, item_name, unit, quantity,
    price_snapshot, currency_snapshot, subtotal
  )
  select
    v_order_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    (line ->> 'unit')::public.item_unit,
    (line ->> 'quantity')::integer,
    (line ->> 'price')::numeric,
    (line ->> 'currency')::public.currency_kind,
    (line ->> 'subtotal')::numeric
  from jsonb_array_elements(v_lines) as line;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'order.create',
    'orders',
    v_order_id,
    null,
    jsonb_build_object(
      'status', 'menunggu',
      'payment_status', v_payment,
      'total_bersih', v_total_bersih,
      'total_kotor', v_total_kotor,
      'items', v_lines,
      'note', v_note,
      'has_proof', v_proof is not null
    )
  );

  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text, text, text)
  from public, anon;
grant execute on function public.create_order(jsonb, text, text, text)
  to authenticated;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.crafting_recipes enable row level security;
alter table public.crafting_recipe_ingredients enable row level security;
alter table public.crafting_requests enable row level security;
alter table public.crafting_request_items enable row level security;

revoke all on public.crafting_recipes from anon;
revoke all on public.crafting_recipe_ingredients from anon;
revoke all on public.crafting_requests from anon;
revoke all on public.crafting_request_items from anon;

grant select on public.crafting_recipes to authenticated;
grant select on public.crafting_recipe_ingredients to authenticated;
grant select on public.crafting_requests to authenticated;
grant select on public.crafting_request_items to authenticated;

grant all privileges on public.crafting_recipes to service_role;
grant all privileges on public.crafting_recipe_ingredients to service_role;
grant all privileges on public.crafting_requests to service_role;
grant all privileges on public.crafting_request_items to service_role;

drop policy if exists "crafting_recipes_select_active" on public.crafting_recipes;
create policy "crafting_recipes_select_active"
on public.crafting_recipes for select
to authenticated
using (public.is_active_member());

drop policy if exists "crafting_recipe_ingredients_select_active"
  on public.crafting_recipe_ingredients;
create policy "crafting_recipe_ingredients_select_active"
on public.crafting_recipe_ingredients for select
to authenticated
using (public.is_active_member());

drop policy if exists "crafting_requests_select_own" on public.crafting_requests;
create policy "crafting_requests_select_own"
on public.crafting_requests for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "crafting_requests_select_review" on public.crafting_requests;
create policy "crafting_requests_select_review"
on public.crafting_requests for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "crafting_request_items_select" on public.crafting_request_items;
create policy "crafting_request_items_select"
on public.crafting_request_items for select
to authenticated
using (
  exists (
    select 1
    from public.crafting_requests cr
    where cr.id = crafting_request_items.request_id
      and (
        cr.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

-- Tanpa policy INSERT/UPDATE/DELETE: semua penulisan lewat RPC.

-- ------------------------------------------------------------
-- save_crafting_recipe — buat atau ubah resep (Waka/Oyabun)
-- p_ingredients: [{ "item_id": uuid, "quantity": int }, ...]
-- ------------------------------------------------------------
create or replace function public.save_crafting_recipe(
  p_id uuid,
  p_name text,
  p_description text,
  p_output_item_id uuid,
  p_output_quantity integer,
  p_ingredients jsonb,
  p_is_active boolean default true,
  p_sort_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_output_name text;
  v_before jsonb;
  v_after jsonb;
  v_recipe_id uuid;
  v_row record;
  v_lines jsonb := '[]'::jsonb;
  v_count integer;
begin
  if v_actor is null or not public.has_permission('catalog.manage') then
    raise exception 'Hanya pengelola katalog yang dapat mengubah resep crafting.'
      using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Nama resep harus 2 sampai 100 karakter.'
      using errcode = '22023';
  end if;

  if p_output_item_id is null then
    raise exception 'Barang hasil crafting wajib dipilih.'
      using errcode = '22023';
  end if;

  select i.name into v_output_name
  from public.items i
  where i.id = p_output_item_id;

  if v_output_name is null then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if p_output_quantity is null or p_output_quantity <= 0
     or p_output_quantity > 999999 then
    raise exception 'Hasil per craft harus antara 1 dan 999999.'
      using errcode = '22023';
  end if;

  if p_ingredients is null
     or jsonb_typeof(p_ingredients) <> 'array'
     or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'Resep harus memiliki minimal satu bahan.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_ingredients) > 30 then
    raise exception 'Satu resep maksimal memuat 30 jenis bahan.'
      using errcode = '22023';
  end if;

  -- Bahan harus unik dan bukan barang hasil itu sendiri.
  if exists (
    select 1
    from jsonb_array_elements(p_ingredients) as entry
    group by (entry ->> 'item_id')
    having count(*) > 1
  ) then
    raise exception 'Bahan yang sama tidak boleh dipilih dua kali.'
      using errcode = '22023';
  end if;

  for v_row in
    select
      (entry ->> 'item_id')::uuid as item_id,
      (entry ->> 'quantity')::integer as quantity
    from jsonb_array_elements(p_ingredients) as entry
  loop
    if v_row.item_id is null then
      raise exception 'Bahan resep tidak valid.'
        using errcode = '22023';
    end if;

    if v_row.quantity is null or v_row.quantity <= 0
       or v_row.quantity > 999999 then
      raise exception 'Jumlah bahan harus antara 1 dan 999999.'
        using errcode = '22023';
    end if;

    if v_row.item_id = p_output_item_id then
      raise exception 'Barang hasil tidak boleh menjadi bahan resepnya sendiri.'
        using errcode = '22023';
    end if;

    select count(*) into v_count
    from public.items i
    where i.id = v_row.item_id;

    if v_count = 0 then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'quantity', v_row.quantity
    );
  end loop;

  if p_id is null then
    insert into public.crafting_recipes (
      name, description, output_item_id, output_quantity,
      is_active, sort_order, created_by, updated_by
    )
    values (
      v_name, v_description, p_output_item_id, p_output_quantity,
      coalesce(p_is_active, true), coalesce(p_sort_order, 0),
      v_actor, v_actor
    )
    returning id into v_recipe_id;

    insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
    select
      v_recipe_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = v_recipe_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.create', 'crafting_recipes', v_recipe_id,
      null,
      v_after || jsonb_build_object('ingredients', v_lines)
    );
  else
    select to_jsonb(r) into v_before
    from public.crafting_recipes r
    where r.id = p_id
    for update;

    if v_before is null then
      raise exception 'Resep crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    update public.crafting_recipes
    set name = v_name,
        description = v_description,
        output_item_id = p_output_item_id,
        output_quantity = p_output_quantity,
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        updated_by = v_actor
    where id = p_id;

    delete from public.crafting_recipe_ingredients
    where recipe_id = p_id;

    insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
    select
      p_id,
      (line ->> 'item_id')::uuid,
      (line ->> 'quantity')::integer
    from jsonb_array_elements(v_lines) as line;

    select to_jsonb(r) into v_after
    from public.crafting_recipes r
    where r.id = p_id;

    insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
    values (
      v_actor, 'crafting_recipe.update', 'crafting_recipes', p_id,
      v_before,
      v_after || jsonb_build_object('ingredients', v_lines)
    );

    v_recipe_id := p_id;
  end if;

  return v_recipe_id;
exception
  when unique_violation then
    raise exception 'Nama resep sudah digunakan.'
      using errcode = '23505';
end;
$$;

revoke all on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) from public, anon;
grant execute on function public.save_crafting_recipe(
  uuid, text, text, uuid, integer, jsonb, boolean, integer
) to authenticated;

-- ------------------------------------------------------------
-- submit_crafting — anggota mengirim permintaan crafting
-- Bahan langsung dicadangkan lewat status 'menunggu'.
-- ------------------------------------------------------------
create or replace function public.submit_crafting(
  p_recipe_id uuid,
  p_batches integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_recipe public.crafting_recipes;
  v_output public.items;
  v_row record;
  v_item record;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_required integer;
  v_output_quantity integer;
  v_request_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_lines jsonb := '[]'::jsonb;
begin
  if v_actor is null or not public.is_active_member() then
    raise exception 'Hanya anggota aktif yang dapat mengirim permintaan crafting.'
      using errcode = '42501';
  end if;

  if p_batches is null or p_batches <= 0 or p_batches > 999 then
    raise exception 'Jumlah craft harus antara 1 dan 999.'
      using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Catatan maksimal 300 karakter.'
      using errcode = '22023';
  end if;

  select * into v_recipe
  from public.crafting_recipes
  where id = p_recipe_id
  for update;

  if not found then
    raise exception 'Resep crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if not v_recipe.is_active then
    raise exception 'Resep "%" sedang tidak aktif.', v_recipe.name
      using errcode = '22023';
  end if;

  v_output_quantity := v_recipe.output_quantity * p_batches;

  if v_output_quantity > 999999 then
    raise exception 'Hasil crafting melebihi batas wajar.'
      using errcode = '22023';
  end if;

  select * into v_output
  from public.items
  where id = v_recipe.output_item_id;

  if not found then
    raise exception 'Barang hasil crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  for v_row in
    select cri.item_id, cri.quantity
    from public.crafting_recipe_ingredients cri
    where cri.recipe_id = p_recipe_id
    order by cri.item_id
  loop
    -- Kunci baris bahan agar dua permintaan serentak diproses berurutan.
    select i.id, i.name into v_item
    from public.items i
    where i.id = v_row.item_id
    for update;

    if not found then
      raise exception 'Bahan resep tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    v_required := v_row.quantity * p_batches;

    select coalesce(sum(m.quantity), 0)::integer
    into v_physical
    from public.stock_movements m
    where m.item_id = v_row.item_id;

    v_reserved := public.reserved_stock_of(v_row.item_id)
      + public.crafting_reserved_stock_of(v_row.item_id);
    v_available := v_physical - v_reserved;

    if v_available < v_required then
      raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
        v_item.name, greatest(v_available, 0), v_required
        using errcode = '23514';
    end if;

    v_lines := v_lines || jsonb_build_object(
      'item_id', v_row.item_id,
      'item_name', v_item.name,
      'quantity', v_required
    );
  end loop;

  insert into public.crafting_requests (
    user_id, recipe_id, recipe_name,
    output_item_id, output_item_name, output_unit, output_quantity,
    batches, status, note
  )
  values (
    v_actor, v_recipe.id, v_recipe.name,
    v_recipe.output_item_id, v_output.name, v_output.unit, v_output_quantity,
    p_batches, 'menunggu', v_note
  )
  returning id into v_request_id;

  insert into public.crafting_request_items (
    request_id, item_id, item_name, unit, quantity
  )
  select
    v_request_id,
    (line ->> 'item_id')::uuid,
    line ->> 'item_name',
    i.unit,
    (line ->> 'quantity')::integer
  from jsonb_array_elements(v_lines) as line
  join public.items i on i.id = (line ->> 'item_id')::uuid;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    'crafting.submit',
    'crafting_requests',
    v_request_id,
    null,
    jsonb_build_object(
      'recipe_id', v_recipe.id,
      'recipe_name', v_recipe.name,
      'batches', p_batches,
      'output_item', v_output.name,
      'output_quantity', v_output_quantity,
      'status', 'menunggu',
      'ingredients', v_lines,
      'note', v_note
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_crafting(uuid, integer, text) from public, anon;
grant execute on function public.submit_crafting(uuid, integer, text) to authenticated;

-- ------------------------------------------------------------
-- decide_crafting — ACC / tolak permintaan crafting
-- ACC: bahan dipotong (withdraw) dan hasil ditambahkan (deposit).
-- ------------------------------------------------------------
create or replace function public.decide_crafting(
  p_request_id uuid,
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
  v_request public.crafting_requests;
  v_item record;
  v_output public.items;
  v_physical integer;
  v_reserved integer;
  v_available integer;
  v_before jsonb;
  v_after jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or not public.has_permission('orders.review') then
    raise exception 'Hanya peninjau yang dapat memproses permintaan crafting.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Permintaan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Permintaan crafting ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_request.user_id = v_actor then
    raise exception 'Tidak dapat memproses permintaan crafting sendiri.'
      using errcode = '42501';
  end if;

  v_before := to_jsonb(v_request);

  if p_approve then
    -- Status berubah lebih dulu agar reservasi permintaan ini lepas
    -- sebelum stok fisik dipotong.
    update public.crafting_requests
    set status = 'disetujui',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = null
    where id = p_request_id;

    for v_item in
      select cri.item_id, cri.item_name, cri.quantity
      from public.crafting_request_items cri
      where cri.request_id = p_request_id
      order by cri.item_id
    loop
      perform 1
      from public.items i
      where i.id = v_item.item_id
      for update;

      select coalesce(sum(m.quantity), 0)::integer
      into v_physical
      from public.stock_movements m
      where m.item_id = v_item.item_id;

      v_reserved := public.reserved_stock_of(v_item.item_id)
        + public.crafting_reserved_stock_of(v_item.item_id);
      v_available := v_physical - v_reserved;

      if v_available < v_item.quantity then
        raise exception 'Stok "%" tidak mencukupi: tersedia %, dibutuhkan %.',
          v_item.item_name, greatest(v_available, 0), v_item.quantity
          using errcode = '23514';
      end if;

      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_item.item_id,
        'crafting_withdraw',
        -v_item.quantity,
        p_request_id,
        v_actor,
        'Bahan crafting: ' || v_request.recipe_name
      );
    end loop;

    select * into v_output
    from public.items
    where id = v_request.output_item_id
    for update;

    if not found then
      raise exception 'Barang hasil crafting tidak ditemukan.'
        using errcode = 'P0002';
    end if;

    insert into public.stock_movements (
      item_id, movement_type, quantity, reference_id, actor_id, note
    )
    values (
      v_request.output_item_id,
      'crafting_deposit',
      v_request.output_quantity,
      p_request_id,
      v_actor,
      'Hasil crafting: ' || v_request.recipe_name
    );
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.crafting_requests
    set status = 'ditolak',
        processed_by = v_actor,
        decided_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_request_id;
  end if;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'crafting.approve' else 'crafting.reject' end,
    'crafting_requests',
    p_request_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.decide_crafting(uuid, boolean, text) from public, anon;
grant execute on function public.decide_crafting(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------
-- cancel_crafting — anggota membatalkan permintaan miliknya
-- ------------------------------------------------------------
create or replace function public.cancel_crafting(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.crafting_requests;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null then
    raise exception 'Sesi tidak valid.'
      using errcode = '42501';
  end if;

  select * into v_request
  from public.crafting_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Permintaan crafting tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_request.user_id <> v_actor then
    raise exception 'Hanya pemilik permintaan yang dapat membatalkannya.'
      using errcode = '42501';
  end if;

  if v_request.status <> 'menunggu' then
    raise exception 'Hanya permintaan yang masih menunggu dapat dibatalkan.'
      using errcode = '22023';
  end if;

  v_before := to_jsonb(v_request);

  update public.crafting_requests
  set status = 'dibatalkan',
      decided_at = now()
  where id = p_request_id;

  select to_jsonb(cr) into v_after
  from public.crafting_requests cr
  where cr.id = p_request_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor, 'crafting.cancel', 'crafting_requests', p_request_id,
    v_before, v_after
  );
end;
$$;

revoke all on function public.cancel_crafting(uuid) from public, anon;
grant execute on function public.cancel_crafting(uuid) to authenticated;

notify pgrst, 'reload schema';
