-- ============================================================
-- Jigokubara-Gumi — Harga Peluru 9mm
-- 0040: isi harga Uang Putih Peluru 9mm
--
-- Peluru 9mm sebelumnya tanpa harga, sehingga PAKET SMG MK2 dan
-- FULL SET tidak dapat di-withdraw ("Harga belum ditentukan").
-- Harga ditetapkan Rp1.000 per pcs.
--
-- Penjagaan `sell_price is null` membuat migrasi ini hanya mengisi
-- harga yang masih kosong: bila pengelola mengubahnya kemudian,
-- menjalankan ulang apply_all.sql tidak menimpa harga baru itu.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================

update public.items
set sell_price = 1000
where lower(btrim(name)) = lower('Peluru 9mm')
  and sell_price is null;

-- Samakan dengan aturan seed (migrasi 0008): harga setor awal mengikuti
-- harga jual bila masih kosong. Paket withdraw dilewati karena bukan
-- barang setoran.
update public.items
set deposit_price = sell_price
where deposit_price is null
  and sell_price is not null
  and bundle_kind is distinct from 'withdraw';

-- Harga paket withdraw diturunkan otomatis oleh trigger migrasi 0039.
select public.recompute_bundle_prices(null);

notify pgrst, 'reload schema';
