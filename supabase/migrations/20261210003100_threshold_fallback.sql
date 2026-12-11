-- ============================================================
-- Jigokubara-Gumi — Ambang Stok untuk Satuan Lain
-- 0031: melengkapi min_stock untuk barang yang satuannya belum
-- tercakup aturan migrasi 0030.
--
-- Migrasi 0030 mengisi ambang berdasarkan pasangan kategori+satuan
-- (paket/pcs). Barang yang satuannya diubah manual menjadi 'clip'
-- — mis. Peluru .44 Magnum — tidak ikut terisi sehingga tetap 0
-- dan status "menipis" tidak pernah muncul untuk barang itu.
--
-- Migrasi ini memakai ambang per kategori tanpa melihat satuan,
-- tetapi hanya menyentuh barang yang min_stock-nya masih 0.
-- Angka yang sudah diatur manual tidak tertimpa.
-- Paket setoran (bundle) tetap dilewati karena tidak punya stok
-- sendiri. Idempoten: aman dijalankan berulang.
-- ============================================================

with defaults (category_name, threshold) as (
  values
    ('Disnaker', 3),
    ('Barang Haram', 10),
    ('Prepare', 2),
    ('Attachment', 2),
    ('Alat Rampok/Heist', 2)
)
update public.items i
set min_stock = d.threshold
from defaults d
join public.categories c
  on lower(btrim(c.name)) = lower(btrim(d.category_name))
where i.category_id = c.id
  and i.min_stock = 0
  and not exists (
    select 1
    from public.item_bundle_contents bc
    where bc.bundle_item_id = i.id
  );

notify pgrst, 'reload schema';
