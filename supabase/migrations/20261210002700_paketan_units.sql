-- ============================================================
-- Jigokubara-Gumi — Fase 10 (Crafting)
-- 0027: satuan barang "Paketan" Haram dihitung per Pcs
--
-- Barang Paketan Jamur, Paketan Singkong, dan Paketan Borax
-- sebelumnya didaftarkan dengan satuan 'paket' tetapi tanpa isi
-- paket (pack_contents kosong). Akibatnya resep crafting
-- menampilkan "Paket" padahal stoknya dihitung per buah.
--
-- Migrasi ini hanya mengubah label satuan menjadi 'pcs' dan
-- TIDAK mengubah angka stok: pack_size barang tersebut memang 1,
-- sehingga 1 paket = 1 pcs.
--
-- Barang yang sudah punya isi paket (mis. "100 Pcs") tidak
-- disentuh agar konversi pcs-nya tetap benar.
-- Idempoten: aman dijalankan berulang.
-- ============================================================

update public.items
set unit = 'pcs'
where lower(btrim(name)) in (
    'paketan jamur',
    'paketan singkong',
    'paketan borax'
  )
  and pack_contents is null
  and unit <> 'pcs';

notify pgrst, 'reload schema';
