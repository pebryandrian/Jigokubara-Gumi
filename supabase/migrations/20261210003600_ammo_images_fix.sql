-- ============================================================
-- Jigokubara-Gumi — Perbaikan Ikon Amunisi
-- 0036: gambar Peluru .44 Magnum dan Peluru .22 Long Rifle
--        tertukar.
--
-- Migrasi 0029 memasang `ammo-da.webp` pada Peluru .44 Magnum.
-- Berkas itu ternyata berisi kotak amunisi senapan (.30 Carbine),
-- bukan peluru revolver, sehingga .44 Magnum tampil sebagai
-- amunisi senapan sementara .22 Long Rifle tidak punya ikon.
--
-- Perbaikan:
--   Peluru .44 Magnum     → 44magnum-ammo.webp   (ikon lama, benar)
--   Peluru .22 Long Rifle → ammo-22longrifle.webp (ikon senapan)
--
-- `ammo-da.webp` kini berisi salinan ikon .44 Magnum yang benar,
-- sehingga database yang belum menjalankan migrasi ini pun tidak
-- menampilkan gambar rusak. Berkas itu bisa dihapus setelah semua
-- lingkungan memakai pemetaan baru.
--
-- Berbeda dari 0017, migrasi ini menimpa path lama karena memang
-- memperbaiki pemetaan yang salah. Idempoten: aman dijalankan
-- berulang.
-- ============================================================

with mapping (item_name, file_name) as (
  values
    ('Peluru .44 Magnum', '44magnum-ammo.webp'),
    ('Peluru .22 Long Rifle', 'ammo-22longrifle.webp')
)
update public.items i
set image_path = '/images/item-inventory/' || m.file_name
from mapping m
where lower(btrim(i.name)) = lower(btrim(m.item_name));

notify pgrst, 'reload schema';
