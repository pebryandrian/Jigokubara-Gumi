-- ============================================================
-- Jigokubara-Gumi — Reset data: aplikasi siap pakai
-- ============================================================
--
-- Menghapus SELURUH data transaksi, riwayat, dan akun anggota
-- (termasuk auth.users) hasil pengujian. Aplikasi kembali
-- bersih: stok 0, saldo brankas 0, tanpa anggota.
--
-- YANG DIHAPUS
--   orders + order_items          deposit / withdraw / PO
--   deposits                      setoran wajib
--   payrolls                      pendapatan anggota
--   treasury_transactions         riwayat brankas uang
--   stock_movements               riwayat stok (stok jadi 0)
--   crafting_requests + items     permintaan crafting
--   business_deals + items        transaksi bisnis
--   announcements, archive_documents
--   activity_logs                 audit log
--   profiles + auth.users         SEMUA akun anggota
--
-- YANG DIPERTAHANKAN (master data)
--   ranks, permissions, rank_permissions
--   categories, items, item_bundle_contents
--   crafting_recipes, crafting_recipe_ingredients
--   treasury_accounts
--   deposit_rules
--   organization_settings
--
-- CARA PAKAI
--   1. Buka Supabase SQL Editor.
--   2. Tempel seluruh isi file ini, lalu klik Run.
--   3. Daftarkan akun pertama lewat /register di aplikasi.
--   4. Isi email akun itu di supabase/bootstrap_oyabun.sql lalu
--      jalankan di SQL Editor agar menjadi Oyabun.
--
-- Semua langkah berada dalam satu transaksi: bila satu gagal,
-- tidak ada yang berubah. Idempoten: aman dijalankan berulang.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Buka sementara kunci append-only.
--    Trigger delete/truncate pada tabel riwayat menolak
--    penghapusan; hanya pemilik tabel (postgres) yang dapat
--    melepasnya, dan semuanya dipasang kembali di langkah 5.
-- ------------------------------------------------------------
alter table public.stock_movements        disable trigger user;
alter table public.treasury_transactions  disable trigger user;
alter table public.deposits               disable trigger user;
alter table public.activity_logs          disable trigger user;

-- ------------------------------------------------------------
-- 2. Kosongkan seluruh data transaksi & riwayat.
-- ------------------------------------------------------------
truncate table
  public.business_deal_items,
  public.business_deals,
  public.crafting_request_items,
  public.crafting_requests,
  public.order_items,
  public.orders,
  public.deposits,
  public.payrolls,
  public.treasury_transactions,
  public.announcements,
  public.archive_documents,
  public.stock_movements,
  public.activity_logs
restart identity cascade;

-- ------------------------------------------------------------
-- 3. Hapus semua akun. public.profiles ikut terhapus lewat
--    foreign key `on delete cascade` ke auth.users.
--    Data auth lain (identities, sessions, refresh tokens)
--    ikut terhapus oleh Supabase Auth.
-- ------------------------------------------------------------
delete from auth.users;

-- ------------------------------------------------------------
-- 4. Bersihkan rujukan pelaku pada master data yang akunnya
--    sudah tidak ada (kolomnya uuid biasa, bukan foreign key).
-- ------------------------------------------------------------
update public.crafting_recipes
set created_by = null,
    updated_by = null;

update public.deposit_rules
set created_by = null;

-- ------------------------------------------------------------
-- 5. Kembalikan kunci append-only.
-- ------------------------------------------------------------
alter table public.stock_movements        enable trigger user;
alter table public.treasury_transactions  enable trigger user;
alter table public.deposits               enable trigger user;
alter table public.activity_logs          enable trigger user;

commit;

-- ------------------------------------------------------------
-- Ringkasan setelah reset (harus 0 untuk data transaksi).
-- ------------------------------------------------------------
select
  (select count(*) from public.profiles)                as anggota,
  (select count(*) from public.orders)                  as "order",
  (select count(*) from public.deposits)                as setoran,
  (select count(*) from public.treasury_transactions)   as transaksi_brankas,
  (select count(*) from public.stock_movements)         as pergerakan_stok,
  (select count(*) from public.crafting_requests)       as crafting,
  (select count(*) from public.business_deals)          as bisnis,
  (select count(*) from public.activity_logs)           as audit_log,
  (select count(*) from public.items)                   as barang,
  (select count(*) from public.categories)              as kategori,
  (select count(*) from public.crafting_recipes)       as resep_crafting;
