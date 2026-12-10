-- ============================================================
-- Jigokubara-Gumi — Fase 6 (Ikon Barang)
-- 0017: mengisi image_path setiap barang dari
-- public/images/item-inventory.
--
-- Hanya mengisi yang masih kosong, sehingga ikon yang sudah
-- diubah manual tidak tertimpa saat migrasi dijalankan ulang.
-- Barang yang belum punya berkas gambar dibiarkan kosong dan
-- ditampilkan dengan ikon kategori di antarmuka.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    -- Disnaker
    ('Bulu Ayam', 'bulu-ayam.webp'),
    ('Kain', 'kain.webp'),
    ('Baju', 'baju.webp'),
    ('Paketan Tambang', 'batu.webp'),
    ('Alumunium powder', 'alumunium-powder.webp'),
    ('Iron powder', 'iron-powder.webp'),
    ('Metalscrap', 'metalscrap.webp'),
    ('Alumunium', 'alumunium.webp'),
    ('Berlian', 'berlian.webp'),
    ('Kaca', 'kaca.webp'),
    ('Botol', 'botol.webp'),
    ('Plastik', 'plastic.webp'),
    ('Karet', 'karet.webp'),
    ('Karung', 'karung.webp'),
    ('Baja', 'baja.webp'),
    ('Kayu Kemasan', 'kayu-kemasan.webp'),
    ('Kulit Babi', 'kulit-babi.webp'),
    ('Kulit Rusa', 'kulit-rusa.webp'),

    -- Barang Haram
    ('Bibit jamur', 'bibit-jamur.webp'),
    ('Jamur Mentah', 'jamur.webp'),
    ('Paketan Jamur', 'jamur.webp'),
    ('Bibit Borax', 'borax.webp'),
    ('Borax Mentah', 'borax.webp'),
    ('Paketan Borax', 'borax.webp'),
    ('Kulit Jadi', 'kulit.webp'),
    ('Kulit Singa Mentah', 'kulit-singa.webp'),
    ('Rolex', 'rolex.webp'),

    -- Prepare
    ('PYTHON', 'weapon_revolver_mk2.webp'),
    ('SMG MK2', 'weapon_smg_mk2.webp'),
    ('COMBAT', 'weapon_combatpistol.webp'),
    ('Medium Armor', 'medium-armor.webp'),
    ('Small Armor', 'small-armor.webp'),
    ('Light Armor', 'light-armor.webp'),
    ('Peluru .44 Magnum', '44magnum-ammo.webp'),
    ('Peluru 9mm', '9mm-ammo.webp'),

    -- Alat Rampok/Heist
    ('Thermite', 'thermite.webp'),
    ('USB Virus', 'usb-virus.webp'),
    ('Alat Peretas', 'alat-peretas.webp'),
    ('Lockpick', 'lockpick.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name))
  and (i.image_path is null or btrim(i.image_path) = '');

notify pgrst, 'reload schema';
