-- ============================================================
-- Jigokubara-Gumi — Fase 3 (Order)
-- 0009: Order, item order, reservasi stok, dan RLS
-- ============================================================

do $$
begin
  create type public.order_status as enum (
    'menunggu', 'disetujui', 'ditolak', 'selesai', 'dibatalkan'
  );
exception
  when duplicate_object then null;
end
$$;

-- ------------------------------------------------------------
-- Order
-- total dipisah per jenis uang karena satu order bisa memuat
-- barang Uang Putih dan Uang Merah sekaligus.
-- ------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  status public.order_status not null default 'menunggu',
  total_bersih numeric(14, 2) not null default 0 check (total_bersih >= 0),
  total_kotor numeric(14, 2) not null default 0 check (total_kotor >= 0),
  note text,
  rejection_reason text,
  processed_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_idx
  on public.orders (user_id, created_at desc);

create index if not exists orders_status_idx
  on public.orders (status, created_at desc);

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
-- Item order (snapshot nama, satuan, dan harga saat order dibuat)
-- ------------------------------------------------------------
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete restrict,
  item_name text not null,
  unit public.item_unit not null,
  quantity integer not null check (quantity > 0),
  price_snapshot numeric(14, 2),
  currency_snapshot public.currency_kind not null,
  subtotal numeric(14, 2),
  created_at timestamptz not null default now()
);

create index if not exists order_items_order_idx
  on public.order_items (order_id);

create index if not exists order_items_item_idx
  on public.order_items (item_id);

-- ------------------------------------------------------------
-- Reservasi stok: jumlah pada order berstatus menunggu
-- ------------------------------------------------------------
create or replace function public.reserved_stock_of(p_item_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(oi.quantity), 0)::integer
  from public.order_items oi
  join public.orders o on o.id = oi.order_id
  where oi.item_id = p_item_id
    and o.status = 'menunggu';
$$;

revoke all on function public.reserved_stock_of(uuid) from public, anon;
grant execute on function public.reserved_stock_of(uuid) to authenticated;

-- ------------------------------------------------------------
-- View stok: physical - reserved, dihitung ulang dari riwayat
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
  coalesce(m.total, 0)::integer as physical_stock,
  coalesce(r.total, 0)::integer as reserved_stock,
  (coalesce(m.total, 0) - coalesce(r.total, 0))::integer as available_stock,
  case
    when coalesce(m.total, 0) - coalesce(r.total, 0) <= 0 then 'habis'
    when i.min_stock > 0
      and coalesce(m.total, 0) - coalesce(r.total, 0) <= i.min_stock then 'menipis'
    else 'tersedia'
  end as stock_status,
  case
    when i.sell_price is null then null
    else round(coalesce(m.total, 0) * i.sell_price, 2)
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
) r on r.item_id = i.id;

revoke all on public.item_stock from public, anon;
grant select on public.item_stock to authenticated, service_role;

-- ------------------------------------------------------------
-- Guard stok: fisik tidak boleh negatif DAN tidak boleh
-- lebih kecil dari jumlah yang sedang dicadangkan.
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

  v_reserved := public.reserved_stock_of(new.item_id);

  if v_next < v_reserved then
    raise exception 'Stok fisik (%) tidak boleh lebih kecil dari stok yang dicadangkan (%).',
      v_next, v_reserved
      using errcode = '23514';
  end if;

  return new;
end;
$$;

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on public.orders from anon;
revoke all on public.order_items from anon;

grant select on public.orders to authenticated;
grant select on public.order_items to authenticated;

grant all privileges on public.orders to service_role;
grant all privileges on public.order_items to service_role;

drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own"
on public.orders for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "orders_select_review" on public.orders;
create policy "orders_select_review"
on public.orders for select
to authenticated
using (public.has_permission('orders.review'));

drop policy if exists "order_items_select" on public.order_items;
create policy "order_items_select"
on public.order_items for select
to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_items.order_id
      and (
        o.user_id = (select auth.uid())
        or public.has_permission('orders.review')
      )
  )
);

-- Tanpa policy INSERT/UPDATE/DELETE: semua penulisan lewat RPC 0010.

notify pgrst, 'reload schema';
