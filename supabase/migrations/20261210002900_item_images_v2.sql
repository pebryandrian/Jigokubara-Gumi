-- ============================================================
-- Jigokubara-Gumi — Ikon Barang (revisi)
-- 0029: mengganti image_path beberapa barang dengan ikon baru
-- beresolusi lebih tinggi (128x128, latar transparan).
--
-- Berbeda dengan 0017 yang hanya mengisi image_path kosong,
-- migrasi ini menimpa path lama karena memang mengganti ikon.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    -- Prepare (Amunisi)
    ('Peluru .50 BMG', 'ammo-50bmg.webp'),
    ('Peluru 7.62x39', 'ammo-762x39.webp'),
    ('Peluru .44 Magnum', 'ammo-da.webp'),

    -- Alat Rampok/Heist
    ('Alat Peretas', 'microchip.webp'),

    -- Disnaker
    ('Kulit Babi', 'kulit-babi.webp'),

    -- Barang Haram
    ('Bibit jamur', 'bibit-jamur.webp'),
    ('Bibit Singkong', 'bibit-singkong.webp'),
    ('Bibit Borax', 'bibit-borax.webp'),
    ('Singkong Mentah', 'singkong-mentah.webp'),
    ('Paketan Jamur', 'paketan-jamur.webp'),
    ('Paketan Singkong', 'paketan-singkong.webp'),
    ('Paketan Borax', 'paketan-borax.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
