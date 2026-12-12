-- ============================================================
-- Jigokubara-Gumi — Paket Withdraw
-- 0034: paket siap-ambil (PAKET PYTHON, PAKET SMG MK2, FULL SET).
--
-- Sebelumnya `item_bundle_contents` hanya dipakai untuk paket
-- setoran (Paketan Tambang): stok paket masuk sebagai komponen
-- saat setoran diverifikasi. Kini ada jenis kedua:
--
--   deposit  → paket setoran. Tidak punya stok sendiri; saat
--              setoran diverifikasi, stok masuk sebagai komponen.
--   withdraw → paket ambil. Tidak punya stok sendiri; saat order
--              disetujui, stok keluar dari komponennya.
--
-- Stok tersedia paket withdraw dihitung dari komponen:
--   min( floor(stok_komponen / kebutuhan_per_paket) )
-- Harga paket = jumlah harga komponennya (disimpan eksplisit
-- sehingga bisa diubah Waka lewat Kelola Barang).
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Jenis paket
-- ------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'bundle_kind') then
    create type public.bundle_kind as enum ('deposit', 'withdraw');
  end if;
end $$;

alter table public.items
  add column if not exists bundle_kind public.bundle_kind;

comment on column public.items.bundle_kind is
  'Jenis paket: deposit (stok masuk komponen saat verifikasi) atau withdraw (stok keluar komponen saat ACC).';

update public.items
set bundle_kind = 'deposit'
where lower(btrim(name)) = 'paketan tambang'
  and bundle_kind is null;

-- ------------------------------------------------------------
-- 2. Barang paket withdraw
-- ------------------------------------------------------------
with data (name, subcategory, sort_order, image_path) as (
  values
    ('PAKET PYTHON', 'Paket', 90, '/images/item-inventory/weapon_revolver_mk2.webp'),
    ('PAKET SMG MK2', 'Paket', 91, '/images/item-inventory/weapon_smg_mk2.webp'),
    ('FULL SET', 'Paket', 92, null)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, sell_price_kotor, deposit_price, currency, min_stock,
  image_path, requires_deposit, is_sellable, is_active, sort_order,
  bundle_kind
)
select
  c.id,
  d.name,
  d.subcategory,
  'paket'::public.item_unit,
  '1 Paket',
  null,
  null,
  null,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  false,
  true,
  true,
  d.sort_order,
  'withdraw'::public.bundle_kind
from data d
join public.categories c on lower(btrim(c.name)) = 'prepare'
where not exists (
  select 1 from public.items i where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- Barang yang sudah ada: pastikan jenis dan statusnya benar.
update public.items
set bundle_kind = 'withdraw',
    is_sellable = true,
    is_active = true,
    unit = 'paket'::public.item_unit
where lower(btrim(name)) in ('paket python', 'paket smg mk2', 'full set');

-- ------------------------------------------------------------
-- 3. Isi paket
-- ------------------------------------------------------------
delete from public.item_bundle_contents bc
using public.items b
where bc.bundle_item_id = b.id
  and lower(btrim(b.name)) in ('paket python', 'paket smg mk2', 'full set');

with contents (bundle_name, component_name, quantity) as (
  values
    -- PAKET PYTHON
    ('PAKET PYTHON', 'PYTHON', 1),
    ('PAKET PYTHON', 'Peluru .44 Magnum', 50),
    ('PAKET PYTHON', 'Medium Armor', 2),
    -- PAKET SMG MK2
    ('PAKET SMG MK2', 'SMG MK2', 1),
    ('PAKET SMG MK2', 'Peluru 9mm', 150),
    ('PAKET SMG MK2', 'Medium Armor', 2),
    -- FULL SET
    ('FULL SET', 'PYTHON', 1),
    ('FULL SET', 'Peluru .44 Magnum', 50),
    ('FULL SET', 'Medium Armor', 2),
    ('FULL SET', 'SMG MK2', 1),
    ('FULL SET', 'Peluru 9mm', 150)
)
insert into public.item_bundle_contents (
  bundle_item_id, component_item_id, quantity
)
select b.id, c.id, k.quantity
from contents k
join public.items b on lower(btrim(b.name)) = lower(btrim(k.bundle_name))
join public.items c on lower(btrim(c.name)) = lower(btrim(k.component_name))
on conflict (bundle_item_id, component_item_id) do update
set quantity = excluded.quantity;

-- ------------------------------------------------------------
-- 4. Harga paket = jumlah harga komponen
-- Hanya diisi bila seluruh komponen punya harga; harga yang sudah
-- diatur manual tidak ditimpa.
-- ------------------------------------------------------------
with totals as (
  select
    bc.bundle_item_id,
    case
      when bool_and(c.sell_price is not null)
        then sum(
          c.sell_price * bc.quantity
            / public.item_pack_size(c.pack_contents)
        )
      else null
    end as total_bersih,
    case
      when bool_and(c.sell_price_kotor is not null)
        then sum(
          c.sell_price_kotor * bc.quantity
            / public.item_pack_size(c.pack_contents)
        )
      else null
    end as total_kotor
  from public.item_bundle_contents bc
  join public.items c on c.id = bc.component_item_id
  group by bc.bundle_item_id
)
update public.items i
set sell_price = t.total_bersih,
    sell_price_kotor = t.total_kotor
from totals t
join public.items b on b.id = t.bundle_item_id
where i.id = b.id
  and b.bundle_kind = 'withdraw'
  and i.sell_price is null;

-- ------------------------------------------------------------
-- 5. Kolom penghubung di order_items
-- Satu baris order_items mewakili satu paket; komponennya
-- diperluas saat cadangan dan ACC dihitung.
-- ------------------------------------------------------------
alter table public.order_items
  add column if not exists bundle_item_id uuid
    references public.items (id) on delete restrict;

create index if not exists order_items_bundle_idx
  on public.order_items (bundle_item_id)
  where bundle_item_id is not null;

-- ------------------------------------------------------------
-- 6. View stok: sertakan jenis paket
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

notify pgrst, 'reload schema';
