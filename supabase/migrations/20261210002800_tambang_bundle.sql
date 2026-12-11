-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0028: Paketan Tambang dipecah menjadi Emas, Besi, Tembaga
--
-- Paketan Tambang kini hanya ada saat setoran. Saat Waka
-- memverifikasi setoran paket, stok yang masuk ke brankas adalah
-- komponennya:
--   1 Paketan Tambang = 21 Emas + 42 Besi + 56 Tembaga
-- Paket itu sendiri tidak pernah punya stok; ia hanya "bungkus"
-- setoran. Komponen dipakai sebagai bahan crafting.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Barang komponen (Emas, Besi, Tembaga)
-- ------------------------------------------------------------
with data (name, subcategory, unit, image_path, sort_order) as (
  values
    ('Emas', 'Tambang', 'pcs', '/images/item-inventory/emas.webp', 24),
    ('Besi', 'Tambang', 'pcs', '/images/item-inventory/besi.webp', 25),
    ('Tembaga', 'Tambang', 'pcs', '/images/item-inventory/tembaga.webp', 26)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, sell_price_kotor, deposit_price, currency, min_stock,
  image_path, requires_deposit, is_sellable, is_active, sort_order
)
select
  c.id,
  d.name,
  d.subcategory,
  d.unit::public.item_unit,
  null,
  null,
  null,
  100,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  false,
  false,
  true,
  d.sort_order
from data d
join public.categories c on lower(btrim(c.name)) = 'disnaker'
where not exists (
  select 1 from public.items i where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- 2. Isi paket
-- ------------------------------------------------------------
create table if not exists public.item_bundle_contents (
  id uuid primary key default gen_random_uuid(),
  bundle_item_id uuid not null references public.items (id) on delete cascade,
  component_item_id uuid not null references public.items (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (bundle_item_id, component_item_id),
  check (bundle_item_id <> component_item_id)
);

create index if not exists item_bundle_contents_bundle_idx
  on public.item_bundle_contents (bundle_item_id);

create index if not exists item_bundle_contents_component_idx
  on public.item_bundle_contents (component_item_id);

alter table public.item_bundle_contents enable row level security;

revoke all on public.item_bundle_contents from anon;
grant select on public.item_bundle_contents to authenticated;
grant all privileges on public.item_bundle_contents to service_role;

drop policy if exists "item_bundle_contents_select_active"
  on public.item_bundle_contents;
create policy "item_bundle_contents_select_active"
on public.item_bundle_contents for select
to authenticated
using (public.is_active_member());

-- Isi Paketan Tambang. Baris lama diganti agar idempoten.
delete from public.item_bundle_contents bc
using public.items b
where bc.bundle_item_id = b.id
  and lower(btrim(b.name)) = 'paketan tambang';

insert into public.item_bundle_contents (
  bundle_item_id, component_item_id, quantity
)
select b.id, c.id, q.quantity
from public.items b
join (
  values ('Emas', 21), ('Besi', 42), ('Tembaga', 56)
) as q (component_name, quantity) on true
join public.items c on lower(btrim(c.name)) = lower(btrim(q.component_name))
where lower(btrim(b.name)) = 'paketan tambang'
on conflict (bundle_item_id, component_item_id) do update
set quantity = excluded.quantity;

-- Paket hanya untuk setoran, bukan barang jual.
update public.items
set is_sellable = false,
    sell_price = null,
    sell_price_kotor = null,
    deposit_price = 12000
where lower(btrim(name)) = 'paketan tambang';

-- ------------------------------------------------------------
-- 2b. Resep lama yang memakai Paketan Tambang dipecah ke komponen
-- agar resep tidak menunjuk barang yang tidak punya stok.
-- ------------------------------------------------------------
insert into public.crafting_recipe_ingredients (recipe_id, item_id, quantity)
select
  cri.recipe_id,
  bc.component_item_id,
  cri.quantity * bc.quantity
from public.crafting_recipe_ingredients cri
join public.item_bundle_contents bc on bc.bundle_item_id = cri.item_id
where cri.item_id = (
  select id from public.items where lower(btrim(name)) = 'paketan tambang'
)
on conflict (recipe_id, item_id) do update
set quantity = public.crafting_recipe_ingredients.quantity + excluded.quantity;

delete from public.crafting_recipe_ingredients cri
using public.items b
where cri.item_id = b.id
  and lower(btrim(b.name)) = 'paketan tambang';

-- ------------------------------------------------------------
-- 3. View stok: tandai barang paket setoran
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

-- ------------------------------------------------------------
-- 4. verify_deposit — pecah paket menjadi komponen
-- Bila barang setoran punya isi paket, stok yang masuk adalah
-- komponennya; paketnya sendiri tidak menambah stok.
-- ------------------------------------------------------------
create or replace function public.verify_deposit(
  p_deposit_id uuid,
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
  v_deposit public.deposits;
  v_item_name text;
  v_has_bundle boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor is null or not public.has_permission('deposits.review') then
    raise exception 'Kamu tidak memiliki izin memverifikasi setoran.'
      using errcode = '42501';
  end if;

  select * into v_deposit
  from public.deposits
  where id = p_deposit_id
  for update;

  if not found then
    raise exception 'Setoran tidak ditemukan.'
      using errcode = 'P0002';
  end if;

  if v_deposit.status <> 'menunggu' then
    raise exception 'Setoran ini sudah diproses sebelumnya.'
      using errcode = '22023';
  end if;

  if v_deposit.user_id = v_actor then
    raise exception 'Tidak dapat memverifikasi setoran sendiri.'
      using errcode = '42501';
  end if;

  select i.name into v_item_name from public.items i where i.id = v_deposit.item_id;

  v_before := to_jsonb(v_deposit);

  if p_approve then
    update public.deposits
    set status = 'diverifikasi',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = null
    where id = p_deposit_id;

    select exists (
      select 1
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id
    ) into v_has_bundle;

    if v_has_bundle then
      -- Paket setoran: stok masuk sebagai komponen.
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      select
        bc.component_item_id,
        'setoran',
        bc.quantity * v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran ' || coalesce(v_item_name, 'paket')
      from public.item_bundle_contents bc
      where bc.bundle_item_id = v_deposit.item_id;
    else
      insert into public.stock_movements (
        item_id, movement_type, quantity, reference_id, actor_id, note
      )
      values (
        v_deposit.item_id,
        'setoran',
        v_deposit.quantity,
        p_deposit_id,
        v_actor,
        'Setoran diverifikasi'
      );
    end if;
  else
    if char_length(v_reason) < 5 then
      raise exception 'Alasan penolakan wajib diisi minimal 5 karakter.'
        using errcode = '22023';
    end if;

    update public.deposits
    set status = 'ditolak',
        verified_by = v_actor,
        verified_at = now(),
        rejection_reason = left(v_reason, 500)
    where id = p_deposit_id;
  end if;

  select to_jsonb(d) into v_after
  from public.deposits d
  where d.id = p_deposit_id;

  insert into public.activity_logs (actor_id, action, entity, entity_id, before, after)
  values (
    v_actor,
    case when p_approve then 'deposit.verify' else 'deposit.reject' end,
    'deposits',
    p_deposit_id,
    v_before,
    v_after
  );
end;
$$;

revoke all on function public.verify_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.verify_deposit(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
