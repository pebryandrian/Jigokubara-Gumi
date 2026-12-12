-- ============================================================
-- Jigokubara-Gumi — Ikon Attachment (0044)
--
-- Keempat barang Attachment sebelumnya tidak punya ikon
-- (image_path kosong), sehingga antarmuka menampilkan ikon
-- kategori berupa kunci pas. Berkas gambarnya sudah tersedia
-- sejak lama di public/images/item-inventory, hanya belum
-- dirujuk oleh migrasi mana pun.
--
-- Pemetaan:
--   EXTENDED PISTOL     -> extended_pistol.webp  (magasin pistol)
--   EXTENDED SMG        -> extended_smg.webp     (magasin SMG)
--   SUPRESOR SMG        -> at_suppressor.webp    (peredam suara)
--   COMPENSATOR PYTHON  -> compensator.webp      (kompensator)
--
-- Menimpa path lama bila ada, karena ini memang penggantian
-- ikon. Idempoten: aman dijalankan berulang.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    ('EXTENDED PISTOL', 'extended_pistol.webp'),
    ('EXTENDED SMG', 'extended_smg.webp'),
    ('SUPRESOR SMG', 'at_suppressor.webp'),
    ('COMPENSATOR PYTHON', 'compensator.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
