-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Katalog Prepare)
-- 0019: tambah Heavy Sniper MK2 dan Assault Rifle MK2 ke Prepare
--
-- Keduanya perlengkapan senjata, jadi ikut kategori Prepare dan
-- dapat diambil dari brankas (is_sellable = true). Harga jual
-- sengaja dikosongkan karena PRD tidak menyebutkan harganya;
-- Waka mengisi lewat Kelola Barang.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

insert into public.items (
  category_id, name, subcategory, unit, pack_contents,
  sell_price, deposit_price, currency, min_stock, image_path,
  description, requires_deposit, is_sellable, is_active, sort_order
)
select
  c.id,
  d.name,
  'Senjata',
  'pcs'::public.item_unit,
  null,
  null,
  null,
  'bersih'::public.currency_kind,
  0,
  d.image_path,
  null,
  false,
  true,
  true,
  d.sort_order
from (
  values
    ('Heavy Sniper MK2', '/images/item-inventory/weapon_heavysniper_mk2.webp', 7),
    ('Assault Rifle MK2', '/images/item-inventory/weapon_assaultrifle_mk2.webp', 8)
) as d (name, image_path, sort_order)
join public.categories c on lower(btrim(c.name)) = 'prepare'
where not exists (
  -- Cek nama secara global: barang yang sudah dipindah kategori
  -- tidak boleh di-seed ulang sebagai duplikat.
  select 1
  from public.items i
  where lower(btrim(i.name)) = lower(btrim(d.name))
);

-- ------------------------------------------------------------
-- Rapikan urutan Prepare: senjata dulu, lalu armor, lalu amunisi.
-- ------------------------------------------------------------
update public.items
set subcategory = 'Senjata',
    sort_order = case name
      when 'PYTHON' then 1
      when 'SMG MK2' then 2
      when 'COMBAT' then 3
      when 'WM Pistol' then 4
      when 'DA Revolver' then 5
      when 'Mini SMG' then 6
      when 'Heavy Sniper MK2' then 7
      when 'Assault Rifle MK2' then 8
      else sort_order
    end
where name in (
  'PYTHON', 'SMG MK2', 'COMBAT', 'WM Pistol', 'DA Revolver', 'Mini SMG',
  'Heavy Sniper MK2', 'Assault Rifle MK2'
);

update public.items
set subcategory = 'Armor',
    sort_order = case name
      when 'Medium Armor' then 9
      when 'Small Armor' then 10
      when 'Light Armor' then 11
      else sort_order
    end
where name in ('Medium Armor', 'Small Armor', 'Light Armor');

update public.items
set subcategory = 'Amunisi',
    sort_order = case name
      when 'Peluru .50 BMG' then 12
      when 'Peluru 7.62x39' then 13
      when 'Peluru .44 Magnum' then 14
      when 'Peluru 9mm' then 15
      when 'Peluru .22 Long Rifle' then 16
      else sort_order
    end
where name in (
  'Peluru .50 BMG',
  'Peluru 7.62x39',
  'Peluru .44 Magnum',
  'Peluru 9mm',
  'Peluru .22 Long Rifle'
);

notify pgrst, 'reload schema';
