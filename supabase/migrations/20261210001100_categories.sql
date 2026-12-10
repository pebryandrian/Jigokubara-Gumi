-- ============================================================
-- Jigokubara-Gumi — Fase 3
-- 0011: Penyesuaian kategori brankas menjadi lima
-- Disnaker, Barang Haram, Prepare, Attachment, Alat Rampok/Heist
-- Idempoten: aman dijalankan berulang.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Kategori baru
-- ------------------------------------------------------------
insert into public.categories (name, description, sort_order, is_active)
values
  (
    'Prepare',
    'Perlengkapan senjata: senjata, amunisi, dan vest/armor.',
    3,
    true
  ),
  (
    'Attachment',
    'Attachment dan aksesori senjata.',
    4,
    true
  ),
  (
    'Alat Rampok/Heist',
    'Peralatan untuk aksi perampokan dan heist.',
    5,
    true
  )
on conflict do nothing;

-- ------------------------------------------------------------
-- 2. Urutan kategori final
-- ------------------------------------------------------------
update public.categories set sort_order = 1 where lower(btrim(name)) = 'disnaker';
update public.categories set sort_order = 2 where lower(btrim(name)) = 'barang haram';
update public.categories set sort_order = 3 where lower(btrim(name)) = 'prepare';
update public.categories set sort_order = 4 where lower(btrim(name)) = 'attachment';
update public.categories set sort_order = 5 where lower(btrim(name)) = 'alat rampok/heist';

update public.categories
set description = 'Barang halal hasil kerja legal.'
where lower(btrim(name)) = 'disnaker'
  and (description is null or btrim(description) = '');

update public.categories
set description = 'Narkotika, bahan olahan, dan barang selundupan.'
where lower(btrim(name)) = 'barang haram'
  and (description is null or btrim(description) = '');

-- ------------------------------------------------------------
-- 3. Pindahkan item ke kategori yang benar
-- ------------------------------------------------------------
-- Prepare: senjata, amunisi, dan armor/vest
update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Prepare'
  and i.name in (
    'PYTHON',
    'SMG MK2',
    'COMBAT',
    'Medium Armor',
    'Small Armor',
    'Light Armor',
    'Peluru .50 BMG',
    'Peluru 7.62x39',
    'Peluru .44 Magnum',
    'Peluru 9mm',
    'Peluru .22 Long Rifle'
  );

update public.items
set subcategory = 'Senjata',
    sort_order = case name
      when 'PYTHON' then 1
      when 'SMG MK2' then 2
      when 'COMBAT' then 3
      else sort_order
    end
where name in ('PYTHON', 'SMG MK2', 'COMBAT');

update public.items
set subcategory = 'Armor',
    sort_order = case name
      when 'Medium Armor' then 4
      when 'Small Armor' then 5
      when 'Light Armor' then 6
      else sort_order
    end
where name in ('Medium Armor', 'Small Armor', 'Light Armor');

update public.items
set subcategory = 'Amunisi',
    sort_order = case name
      when 'Peluru .50 BMG' then 7
      when 'Peluru 7.62x39' then 8
      when 'Peluru .44 Magnum' then 9
      when 'Peluru 9mm' then 10
      when 'Peluru .22 Long Rifle' then 11
      else sort_order
    end
where name in (
  'Peluru .50 BMG',
  'Peluru 7.62x39',
  'Peluru .44 Magnum',
  'Peluru 9mm',
  'Peluru .22 Long Rifle'
);

-- Attachment
update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Attachment'
  and i.name in (
    'EXTENDED PISTOL',
    'EXTENDED SMG',
    'SUPRESOR SMG',
    'COMPENSATOR PYTHON'
  );

update public.items
set subcategory = null,
    sort_order = case name
      when 'EXTENDED PISTOL' then 1
      when 'EXTENDED SMG' then 2
      when 'SUPRESOR SMG' then 3
      when 'COMPENSATOR PYTHON' then 4
      else sort_order
    end
where name in (
  'EXTENDED PISTOL',
  'EXTENDED SMG',
  'SUPRESOR SMG',
  'COMPENSATOR PYTHON'
);

-- Alat Rampok/Heist
update public.items i
set category_id = c.id
from public.categories c
where c.name = 'Alat Rampok/Heist'
  and i.name in ('Thermite', 'USB Virus', 'Alat Peretas', 'Lockpick');

update public.items
set subcategory = null,
    sort_order = case name
      when 'Thermite' then 1
      when 'USB Virus' then 2
      when 'Alat Peretas' then 3
      when 'Lockpick' then 4
      else sort_order
    end
where name in ('Thermite', 'USB Virus', 'Alat Peretas', 'Lockpick');

-- Rolex pindah ke Barang Haram (kategori Hasil Jewelry dihapus)
update public.items i
set category_id = c.id,
    subcategory = 'Hasil Jewelry',
    sort_order = 12
from public.categories c
where c.name = 'Barang Haram'
  and i.name = 'Rolex';

-- Pastikan sub-kategori Barang Haram rapi
update public.items
set subcategory = 'Narkotika & Olahan'
where name in (
  'Bibit jamur',
  'Jamur Mentah',
  'Paketan Jamur',
  'Bibit Singkong',
  'Singkong Mentah',
  'Paketan Singkong',
  'Bibit Borax',
  'Borax Mentah',
  'Paketan Borax'
);

update public.items
set subcategory = 'Bahan Olahan'
where name in ('Kulit Jadi', 'Kulit Singa Mentah');

-- ------------------------------------------------------------
-- 4. Hapus kategori yang tidak dipakai lagi
-- ------------------------------------------------------------
delete from public.categories c
where lower(btrim(c.name)) = 'hasil jewelry'
  and not exists (
    select 1 from public.items i where i.category_id = c.id
  );

notify pgrst, 'reload schema';
