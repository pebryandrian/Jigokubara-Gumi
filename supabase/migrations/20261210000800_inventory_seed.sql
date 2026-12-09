-- ============================================================
-- Jigokubara-Gumi — Fase 2 (Brankas)
-- 0008: Jabatan Waka, penyesuaian izin, dan katalog awal
-- ============================================================

-- ------------------------------------------------------------
-- Jabatan Waka (pengelola operasional) sesuai PRD v2
-- ------------------------------------------------------------
insert into public.ranks (name, is_system)
values ('Waka', true)
on conflict (name) do update set is_system = excluded.is_system;

-- Oyabun selalu memegang seluruh permission yang ada.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Oyabun'
on conflict do nothing;

-- ------------------------------------------------------------
-- Aniki = anggota: lihat katalog & brankas, buat order,
-- input setoran, lihat pendapatan sendiri.
-- ------------------------------------------------------------
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Aniki';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Aniki'
  and p.code in ('inventory.read', 'treasury.read')
on conflict do nothing;

-- ------------------------------------------------------------
-- Waka = seluruh hak Aniki + pengelolaan operasional.
-- Tanpa members.approve, members.manage, settings.manage, audit.read.
-- ------------------------------------------------------------
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Waka';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Waka'
  and p.code in (
    'inventory.read',
    'inventory.manage',
    'catalog.manage',
    'treasury.read',
    'treasury.write',
    'orders.review',
    'deposits.review',
    'deposits.rules',
    'payroll.pay',
    'archives.manage',
    'announcements.manage'
  )
on conflict do nothing;

-- ------------------------------------------------------------
-- Kategori awal
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order)
values
  ('Disnaker', 'Barang hasil kerja legal yang diperdagangkan brankas.', 1),
  ('Barang Haram', 'Barang terlarang dan perlengkapan operasi.', 2),
  ('Hasil Jewelry', 'Barang bernilai tinggi hasil rampasan.', 3)
on conflict do nothing;

-- ------------------------------------------------------------
-- Katalog awal sesuai PRD v2 bagian 5.7 (54 item)
-- ------------------------------------------------------------
with data (
  category_name, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, sort_order
) as (
  values
    -- Disnaker (23)
    ('Disnaker', 'Bulu Ayam', null, 'paket', '100 Pcs', 15000, null, 'bersih', 1),
    ('Disnaker', 'Bulu Babi', null, 'paket', '100 Pcs', 22000, null, 'bersih', 2),
    ('Disnaker', 'Bulu Rubah', null, 'paket', '100 Pcs', 30000, null, 'bersih', 3),
    ('Disnaker', 'Kain', null, 'paket', '80 Pcs', 16000, null, 'bersih', 4),
    ('Disnaker', 'Baju', null, 'paket', '40 Pcs', 17000, null, 'bersih', 5),
    ('Disnaker', 'Paketan Tambang', null, 'paket', '21 Emas, 42 Besi, 56 Tembaga', 12000, null, 'bersih', 6),
    ('Disnaker', 'Alumunium powder', null, 'paket', '100 Pcs', 12000, null, 'bersih', 7),
    ('Disnaker', 'Iron powder', null, 'paket', '100 Pcs', 12000, null, 'bersih', 8),
    ('Disnaker', 'Metalscrap', null, 'paket', '100 Pcs', 14000, null, 'bersih', 9),
    ('Disnaker', 'Alumunium', null, 'paket', '100 Pcs', 14000, null, 'bersih', 10),
    ('Disnaker', 'Berlian', null, 'pcs', null, 3000, null, 'bersih', 11),
    ('Disnaker', 'Kaca', null, 'paket', '100 Pcs', 25000, null, 'bersih', 12),
    ('Disnaker', 'Botol', null, 'paket', '100 Pcs', 25000, null, 'bersih', 13),
    ('Disnaker', 'Plastik', null, 'paket', '100 Pcs', 14000, null, 'bersih', 14),
    ('Disnaker', 'Karet', null, 'paket', '100 Pcs', 10000, null, 'bersih', 15),
    ('Disnaker', 'Karung', null, 'paket', '100 Pcs', 12000, null, 'bersih', 16),
    ('Disnaker', 'Baja', null, 'paket', '100 Pcs', 14000, null, 'bersih', 17),
    ('Disnaker', 'Kayu Kemasan', null, 'paket', '100 Pcs', 14000, null, 'bersih', 18),
    ('Disnaker', 'Serbuk Kayu', null, 'paket', '100 Pcs', 14000, null, 'bersih', 19),
    ('Disnaker', 'Kotoran Hewan', null, 'paket', '100 Pcs', 14000, null, 'bersih', 20),
    ('Disnaker', 'Kulit Babi', null, 'paket', '36 Pcs', 18000, null, 'bersih', 21),
    ('Disnaker', 'Kulit Rusa', null, 'paket', '16 Pcs', 15000, null, 'bersih', 22),
    ('Disnaker', 'Pupuk', null, 'pcs', null, 1000, null, 'bersih', 23),

    -- Barang Haram (30)
    ('Barang Haram', 'Bibit jamur', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 1),
    ('Barang Haram', 'Jamur Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 2),
    ('Barang Haram', 'Paketan Jamur', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 3),
    ('Barang Haram', 'Bibit Singkong', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 4),
    ('Barang Haram', 'Singkong Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 5),
    ('Barang Haram', 'Paketan Singkong', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 6),
    ('Barang Haram', 'Bibit Borax', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 7),
    ('Barang Haram', 'Borax Mentah', 'Narkotika & Olahan', 'pcs', null, null, null, 'bersih', 8),
    ('Barang Haram', 'Paketan Borax', 'Narkotika & Olahan', 'paket', null, null, null, 'bersih', 9),
    ('Barang Haram', 'Kulit Jadi', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 10),
    ('Barang Haram', 'Kulit Singa Mentah', 'Bahan Olahan', 'pcs', null, null, null, 'bersih', 11),
    ('Barang Haram', 'PYTHON', 'Senjata', 'pcs', null, null, null, 'bersih', 12),
    ('Barang Haram', 'SMG MK2', 'Senjata', 'pcs', null, null, null, 'bersih', 13),
    ('Barang Haram', 'COMBAT', 'Senjata', 'pcs', null, null, null, 'bersih', 14),
    ('Barang Haram', 'Medium Armor', 'Armor', 'pcs', null, null, null, 'bersih', 15),
    ('Barang Haram', 'Small Armor', 'Armor', 'pcs', null, null, null, 'bersih', 16),
    ('Barang Haram', 'Light Armor', 'Armor', 'pcs', null, null, null, 'bersih', 17),
    ('Barang Haram', 'Peluru .50 BMG', 'Amunisi', 'pcs', null, null, null, 'bersih', 18),
    ('Barang Haram', 'Peluru 7.62x39', 'Amunisi', 'pcs', null, null, null, 'bersih', 19),
    ('Barang Haram', 'Peluru .44 Magnum', 'Amunisi', 'pcs', null, null, null, 'bersih', 20),
    ('Barang Haram', 'Peluru 9mm', 'Amunisi', 'pcs', null, null, null, 'bersih', 21),
    ('Barang Haram', 'Peluru .22 Long Rifle', 'Amunisi', 'pcs', null, null, null, 'bersih', 22),
    ('Barang Haram', 'Thermite', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 23),
    ('Barang Haram', 'USB Virus', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 24),
    ('Barang Haram', 'Alat Peretas', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 25),
    ('Barang Haram', 'Lockpick', 'Perlengkapan / Heist', 'pcs', null, null, null, 'bersih', 26),
    ('Barang Haram', 'EXTENDED PISTOL', 'Attachment Senjata', 'pcs', null, 80000, null, 'kotor', 27),
    ('Barang Haram', 'EXTENDED SMG', 'Attachment Senjata', 'pcs', null, 80000, null, 'kotor', 28),
    ('Barang Haram', 'SUPRESOR SMG', 'Attachment Senjata', 'pcs', null, 70000, null, 'kotor', 29),
    ('Barang Haram', 'COMPENSATOR PYTHON', 'Attachment Senjata', 'pcs', null, 120000, null, 'kotor', 30),

    -- Hasil Jewelry (1)
    ('Hasil Jewelry', 'Rolex', null, 'pcs', null, null, null, 'bersih', 1)
)
insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, sort_order
)
select
  c.id, d.name, d.subcategory, d.unit::public.item_unit, d.pack_contents,
  d.sell_price::numeric, d.deposit_price::numeric,
  d.currency::public.currency_kind, d.sort_order
from data d
join public.categories c on lower(btrim(c.name)) = lower(btrim(d.category_name))
where not exists (
  select 1
  from public.items i
  where i.category_id = c.id
    and lower(btrim(i.name)) = lower(btrim(d.name))
);

notify pgrst, 'reload schema';
