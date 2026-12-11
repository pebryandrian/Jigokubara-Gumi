-- ============================================================
-- Jigokubara-Gumi — Ambang Stok Minimum Awal
-- 0030: mengisi min_stock untuk barang yang masih 0.
--
-- Sebelum migrasi ini semua barang punya min_stock = 0, sehingga
-- status "menipis" tidak pernah muncul dan peringatan stok di
-- dashboard hanya menampilkan barang yang benar-benar habis.
--
-- Nilai di bawah adalah titik awal yang wajar, bukan aturan bisnis
-- baku. Waka dapat mengubahnya per barang lewat Kelola Barang.
-- Hanya barang dengan min_stock = 0 yang diisi, sehingga angka yang
-- sudah diatur manual tidak tertimpa saat migrasi dijalankan ulang.
-- Paket setoran (bundle) dilewati karena tidak punya stok sendiri.
-- ============================================================

with defaults (category_name, unit, threshold) as (
  values
    -- Barang curah Disnaker: 3 paket atau 10 pcs.
    ('Disnaker', 'paket', 3),
    ('Disnaker', 'pcs', 10),
    -- Bahan olahan haram dipakai crafting, cadangannya lebih tinggi.
    ('Barang Haram', 'pcs', 10),
    -- Senjata, armor, amunisi, attachment, dan alat heist bersifat
    -- satuan; 2 buah sudah cukup sebagai peringatan.
    ('Prepare', 'pcs', 2),
    ('Attachment', 'pcs', 2),
    ('Alat Rampok/Heist', 'pcs', 2)
)
update public.items i
set min_stock = d.threshold
from defaults d
join public.categories c
  on lower(btrim(c.name)) = lower(btrim(d.category_name))
where i.category_id = c.id
  and i.unit::text = d.unit
  and i.min_stock = 0
  and not exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  );

notify pgrst, 'reload schema';
