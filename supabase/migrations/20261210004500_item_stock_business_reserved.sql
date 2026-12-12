-- ============================================================
-- Jigokubara-Gumi — Perbaikan cadangan Bisnis pada item_stock (0045)
--
-- Migrasi 0043 (preorder) membuat ulang view public.item_stock
-- untuk mengecualikan baris preorder dari cadangan. Saat menulis
-- ulang, cabang cadangan Bisnis (barang keluar yang masih
-- menunggu) ikut hilang.
--
-- Akibatnya, transaksi Bisnis yang menunggu tidak lagi mengurangi
-- stok tersedia: `available_stock` kembali penuh padahal stok itu
-- sudah dijanjikan ke mitra. Angka ini dipakai pemilih barang,
-- validasi pesanan, dan pengajuan Bisnis berikutnya, sehingga
-- stok bisa dijanjikan dua kali.
--
-- Migrasi ini mengembalikan cabang tersebut sambil tetap
-- mempertahankan aturan preorder dari 0043:
--   - preorder    : tidak mencadangkan stok
--   - order biasa : mencadangkan stok (paket lewat komponennya)
--   - crafting    : mencadangkan bahan
--   - bisnis      : mencadangkan barang keluar yang menunggu
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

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
    -- Order barang biasa; preorder tidak mencadangkan stok.
    select oi.item_id, oi.quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'menunggu'
      and not oi.is_preorder
      and oi.bundle_item_id is null
    union all
    -- Order paket: cadangan dihitung pada komponennya.
    select bc.component_item_id as item_id,
           oi.quantity * bc.quantity as quantity
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.item_bundle_contents bc on bc.bundle_item_id = oi.bundle_item_id
    where o.status = 'menunggu'
      and not oi.is_preorder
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

notify pgrst, 'reload schema';
