-- ============================================================
-- Jigokubara-Gumi — Fase 1
-- 0005: Seed jabatan, permission, dan pengaturan awal
-- ============================================================

insert into public.ranks (name, is_system)
values ('Oyabun', true), ('Aniki', true)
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

-- Default Aniki: operasional keuangan dan inventaris.
-- Sengaja TANPA members.approve, members.manage, settings.manage, dan audit.read.
insert into public.rank_permissions (rank_id, permission_id)
select r.id, p.id
from public.ranks r
cross join public.permissions p
where r.name = 'Aniki'
  and p.code in (
    'treasury.read',
    'treasury.write',
    'inventory.read',
    'inventory.manage',
    'catalog.manage',
    'orders.review',
    'deposits.review',
    'deposits.rules',
    'payroll.pay'
  )
on conflict do nothing;

insert into public.organization_settings (key, value)
values ('org_name', to_jsonb('Jigokubara-Gumi'::text))
on conflict (key) do nothing;

-- Segarkan cache skema PostgREST agar tabel, view, dan RPC langsung terdeteksi.
notify pgrst, 'reload schema';