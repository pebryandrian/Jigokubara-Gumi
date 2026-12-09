-- ============================================================
-- Jigokubara-Gumi — Seed manual (opsional setelah migrasi)
-- Jalankan di Supabase SQL Editor atau: supabase db reset
-- File ini idempoten dan aman dijalankan berulang.
-- Katalog awal (kategori + 54 barang) sudah ikut di migrasi 0008.
-- ============================================================

insert into public.ranks (name, is_system)
values ('Oyabun', true), ('Waka', true), ('Aniki', true)
on conflict (name) do update set is_system = excluded.is_system;

insert into public.permissions (code, description)
values
  ('members.approve', 'Menyetujui atau menolak pendaftaran anggota'),
  ('members.manage', 'Mengubah jabatan dan status anggota'),
  ('treasury.read', 'Melihat saldo dan riwayat brankas'),
  ('treasury.write', 'Mencatat pemasukan, pengeluaran, dan setoran'),
  ('inventory.read', 'Melihat katalog dan stok inventaris'),
  ('inventory.manage', 'Mencatat pergerakan dan koreksi stok'),
  ('catalog.manage', 'Mengelola katalog, kategori, dan harga'),
  ('orders.review', 'Meninjau, menyetujui, dan menolak order'),
  ('deposits.review', 'Memverifikasi setoran wajib anggota'),
  ('deposits.rules', 'Mengatur aturan setoran wajib'),
  ('payroll.pay', 'Menandai pembayaran pendapatan anggota'),
  ('audit.read', 'Membaca audit log organisasi'),
  ('archives.manage', 'Mengelola arsip dokumen organisasi'),
  ('announcements.manage', 'Membuat dan mengelola pengumuman'),
  ('settings.manage', 'Mengubah pengaturan organisasi')
on conflict (code) do update set description = excluded.description;

-- Oyabun otomatis memiliki seluruh permission.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Oyabun'
on conflict do nothing;

-- Aniki = anggota: lihat katalog & brankas saja.
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Aniki';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Aniki'
  and p.code in ('inventory.read', 'treasury.read')
on conflict do nothing;

-- Waka = pengelola operasional, tanpa hak Master.
delete from public.rank_permissions rp
using public.ranks r, public.permissions p
where rp.rank_id = r.id
  and rp.permission_id = p.id
  and r.name = 'Waka';

insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Waka'
  and p.code in (
    'inventory.read',
    'inventory.manage',
    'catalog.manage',
    'treasury.read',
    'treasury.write',
    'orders.review',
    'deposits.review',
    'deposits.rules',
    'payroll.pay',
    'archives.manage',
    'announcements.manage'
  )
on conflict do nothing;

insert into public.organization_settings (key, value)
values ('org_name', to_jsonb('Jigokubara-Gumi'::text))
on conflict (key) do nothing;

notify pgrst, 'reload schema';
