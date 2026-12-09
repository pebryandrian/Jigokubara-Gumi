-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0006: Kategori, barang, riwayat stok, dan view stok
-- ============================================================

-- ------------------------------------------------------------
-- Enum
-- ------------------------------------------------------------
do $$
begin
  create type public.item_unit as enum ('pcs', 'paket', 'clip');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.currency_kind as enum ('bersih', 'kotor');
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create type public.stock_movement_type as enum (
    'restock', 'order', 'setoran', 'koreksi'
  );
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Kategori barang
-- ------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(btrim(name)) between 2 and 60),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists categories_name_lower_unique
  on public.categories (lower(btrim(name)));

create index if not exists categories_sort_idx
  on public.categories (sort_order, name);

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
before update on public.categories
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Barang
-- Harga disimpan sebagai angka polos; jenis mata uang menentukan
-- apakah nilainya Uang Putih (bersih) atau Uang Merah (kotor).
-- ------------------------------------------------------------
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id) on delete restrict,
  name text not null
    check (char_length(btrim(name)) between 2 and 80),
  subcategory text,
  unit public.item_unit not null default 'pcs',
  pack_contents text,
  sell_price numeric(14, 2)
    check (sell_price is null or sell_price >= 0),
  deposit_price numeric(14, 2)
    check (deposit_price is null or deposit_price >= 0),
  currency public.currency_kind not null default 'bersih',
  min_stock integer not null default 0 check (min_stock >= 0),
  image_path text,
  description text,
  requires_deposit boolean not null default false,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists items_category_name_lower_unique
  on public.items (category_id, lower(btrim(name)));

create index if not exists items_category_idx
  on public.items (category_id, sort_order, name);

create index if not exists items_active_idx
  on public.items (is_active);

drop trigger if exists items_set_updated_at on public.items;
create trigger items_set_updated_at
before update on public.items
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Riwayat stok (insert-only)
-- quantity bertanda: positif menambah, negatif mengurangi.
-- ------------------------------------------------------------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete restrict,
  movement_type public.stock_movement_type not null,
  quantity integer not null check (quantity <> 0),
  reference_id uuid,
  -- Tanpa FK: riwayat harus tetap utuh walau akun dihapus.
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_item_idx
  on public.stock_movements (item_id, created_at desc);

create index if not exists stock_movements_created_idx
  on public.stock_movements (created_at desc);

create index if not exists stock_movements_reference_idx
  on public.stock_movements (reference_id)
  where reference_id is not null;

-- ------------------------------------------------------------
-- Guard 1: stok tidak boleh negatif.
-- Kunci baris items agar dua transaksi serentak diproses berurutan.
-- ------------------------------------------------------------
create or replace function public.guard_stock_not_negative()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current integer;
begin
  perform 1
  from public.items
  where id = new.item_id
  for update;

  select coalesce(sum(m.quantity), 0)::integer
  into v_current
  from public.stock_movements m
  where m.item_id = new.item_id;

  if v_current + new.quantity < 0 then
    raise exception 'Stok tidak mencukupi: tersedia %, diminta %.',
      v_current, abs(new.quantity)
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists stock_movements_guard_negative on public.stock_movements;
create trigger stock_movements_guard_negative
before insert on public.stock_movements
for each row execute function public.guard_stock_not_negative();

-- ------------------------------------------------------------
-- Guard 2: riwayat stok tidak boleh diubah atau dihapus
-- ------------------------------------------------------------
create or replace function public.prevent_stock_movement_mutation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  raise exception 'Riwayat stok bersifat insert-only: perubahan dan penghapusan diblokir.'
    using errcode = '42501';
end;
$$;

drop trigger if exists stock_movements_block_update on public.stock_movements;
create trigger stock_movements_block_update
before update on public.stock_movements
for each row execute function public.prevent_stock_movement_mutation();

drop trigger if exists stock_movements_block_delete on public.stock_movements;
create trigger stock_movements_block_delete
before delete on public.stock_movements
for each row execute function public.prevent_stock_movement_mutation();

drop trigger if exists stock_movements_block_truncate on public.stock_movements;
create trigger stock_movements_block_truncate
before truncate on public.stock_movements
for each statement execute function public.prevent_stock_movement_mutation();

-- ------------------------------------------------------------
-- View stok per barang.
-- reserved_stock disiapkan untuk Fase 3 (order menunggu); saat ini 0.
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
  i.deposit_price,
  i.currency,
  i.min_stock,
  i.image_path,
  i.description,
  i.requires_deposit,
  i.is_active,
  i.sort_order,
  i.created_at,
  i.updated_at,
  coalesce(sum(m.quantity), 0)::integer as physical_stock,
  0::integer as reserved_stock,
  coalesce(sum(m.quantity), 0)::integer as available_stock,
  case
    when coalesce(sum(m.quantity), 0) <= 0 then 'habis'
    when i.min_stock > 0 and coalesce(sum(m.quantity), 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when i.sell_price is null then null
    else round(coalesce(sum(m.quantity), 0) * i.sell_price, 2)
  end as stock_value
from public.items i
left join public.stock_movements m on m.item_id = i.id
group by i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.stock_movements enable row level security;

revoke all on public.categories from anon;
revoke all on public.items from anon;
revoke all on public.stock_movements from anon;

-- Baca untuk anggota aktif; seluruh penulisan lewat RPC SECURITY DEFINER.
grant select on public.categories to authenticated;
grant select on public.items to authenticated;
grant select on public.stock_movements to authenticated;

grant usage on schema public to service_role;
grant all privileges on public.categories to service_role;
grant all privileges on public.items to service_role;
grant all privileges on public.stock_movements to service_role;
grant select on public.item_stock to service_role;

drop policy if exists "categories_select_active" on public.categories;
create policy "categories_select_active"
on public.categories for select
to authenticated
using (public.is_active_member());

drop policy if exists "items_select_active" on public.items;
create policy "items_select_active"
on public.items for select
to authenticated
using (public.is_active_member());

drop policy if exists "stock_movements_select_active" on public.stock_movements;
create policy "stock_movements_select_active"
on public.stock_movements for select
to authenticated
using (public.is_active_member());

-- Sengaja tanpa policy INSERT/UPDATE/DELETE pada ketiga tabel.
-- Penulisan hanya dapat terjadi melalui RPC di migrasi 0007.

notify pgrst, 'reload schema';
