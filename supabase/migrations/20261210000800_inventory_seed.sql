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
-- Kategori awal (lima kategori brankas)
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order)
values
  ('Disnaker', 'Barang halal hasil kerja legal.', 1),
  ('Barang Haram', 'Narkotika, bahan olahan, dan barang selundupan.', 2),
  (
    'Prepare',
    'Perlengkapan senjata: senjata, amunisi, dan vest/armor.',
    3
  ),
  ('Attachment', 'Attachment dan aksesori senjata.', 4),
  (
    'Alat Rampok/Heist',
    'Peralatan untuk aksi perampokan dan heist.',
    5
  )
on conflict do nothing;

-- ------------------------------------------------------------
-- Katalog awal (54 item) sesuai keputusan kategori terbaru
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

    -- Barang Haram (12)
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
    ('Barang Haram', 'Rolex', 'Hasil Jewelry', 'pcs', null, null, null, 'bersih', 12),

    -- Prepare (11): senjata, armor/vest, amunisi
    ('Prepare', 'PYTHON', 'Senjata', 'pcs', null, null, null, 'bersih', 1),
    ('Prepare', 'SMG MK2', 'Senjata', 'pcs', null, null, null, 'bersih', 2),
    ('Prepare', 'COMBAT', 'Senjata', 'pcs', null, null, null, 'bersih', 3),
    ('Prepare', 'Medium Armor', 'Armor', 'pcs', null, null, null, 'bersih', 4),
    ('Prepare', 'Small Armor', 'Armor', 'pcs', null, null, null, 'bersih', 5),
    ('Prepare', 'Light Armor', 'Armor', 'pcs', null, null, null, 'bersih', 6),
    ('Prepare', 'Peluru .50 BMG', 'Amunisi', 'pcs', null, null, null, 'bersih', 7),
    ('Prepare', 'Peluru 7.62x39', 'Amunisi', 'pcs', null, null, null, 'bersih', 8),
    ('Prepare', 'Peluru .44 Magnum', 'Amunisi', 'pcs', null, null, null, 'bersih', 9),
    ('Prepare', 'Peluru 9mm', 'Amunisi', 'pcs', null, null, null, 'bersih', 10),
    ('Prepare', 'Peluru .22 Long Rifle', 'Amunisi', 'pcs', null, null, null, 'bersih', 11),

    -- Attachment (4)
    ('Attachment', 'EXTENDED PISTOL', null, 'pcs', null, 80000, null, 'kotor', 1),
    ('Attachment', 'EXTENDED SMG', null, 'pcs', null, 80000, null, 'kotor', 2),
    ('Attachment', 'SUPRESOR SMG', null, 'pcs', null, 70000, null, 'kotor', 3),
    ('Attachment', 'COMPENSATOR PYTHON', null, 'pcs', null, 120000, null, 'kotor', 4),

    -- Alat Rampok/Heist (4)
    ('Alat Rampok/Heist', 'Thermite', null, 'pcs', null, null, null, 'bersih', 1),
    ('Alat Rampok/Heist', 'USB Virus', null, 'pcs', null, null, null, 'bersih', 2),
    ('Alat Rampok/Heist', 'Alat Peretas', null, 'pcs', null, null, null, 'bersih', 3),
    ('Alat Rampok/Heist', 'Lockpick', null, 'pcs', null, null, null, 'bersih', 4)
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
  -- Cek nama secara global, bukan per kategori: item yang sudah dipindah
  -- ke kategori lain tidak boleh di-seed ulang sebagai duplikat.
  select 1
  from public.items i
  where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- Harga setor awal = harga jual, agar modul setoran langsung bisa
-- dipakai. Waka dapat mengubahnya lewat Kelola Barang.
-- Hanya mengisi yang masih kosong, jadi perubahan manual tidak tertimpa.
-- ------------------------------------------------------------
update public.items
set deposit_price = sell_price
where deposit_price is null
  and sell_price is not null;

notify pgrst, 'reload schema';
