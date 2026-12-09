# Akun Uji (Lingkungan Pengembangan)

Akun berikut sudah dibuat di proyek Supabase pengembangan
`ftiqhrlwesbqirkzuzvi` untuk memverifikasi Fase 1.

> **PERINGATAN:** Ini kredensial lemah yang sengaja mudah diingat.
> **Hapus semua akun ini sebelum produksi.**

| Peran | Email | Kata sandi | Status | Jabatan |
|---|---|---|---|---|
| Oyabun | `oyabun.test@jigokubara.test` | `Jigokubara#2026!Test` | `active` | Oyabun |
| Waka | `waka.test@jigokubara.test` | `Waka#2026!Test` | `active` | Waka |
| Aniki | `pending.test@jigokubara.test` | `Pending#2026!Test` | `active` | Aniki |
| Ditolak | `aniki.test@jigokubara.test` | `Aniki#2026!Test` | `rejected` | — |

Catatan:

- Email uji memakai domain `.test` (bukan domain nyata) dan **sudah dikonfirmasi**
  lewat Admin API, sehingga bisa langsung login tanpa kotak masuk.
- Akun **Aniki** awalnya `pending`, lalu disetujui lewat UI `/organization`
  sebagai bagian pengujian alur persetujuan.
- Akun **Ditolak** dibuat untuk menguji halaman `/pending` dengan alasan
  penolakan.
- Nama IC dan username: `Renji Oyabun`/`oyabun_test`, `Sora Waka`/`sora_waka`,
  `Aoi Pending`/`aoi_pending`, `Kaito Aniki`/`kaito_aniki`.

## Yang sudah diverifikasi dengan akun ini

| Skenario | Hasil |
|---|---|
| Login Oyabun → `/dashboard` | Lulus |
| Menu Oyabun lengkap (Organisasi, Master, Audit, Pengaturan) | Lulus |
| Login Aniki → `/dashboard`, tanpa menu Organisasi/Master/Audit/Pengaturan | Lulus |
| Aniki akses `/settings`, `/master`, `/audit-log`, `/organization`, `/archives` | Ditolak ke `/no-access` |
| Pengguna pending akses `/dashboard`, `/organization`, `/treasury`, `/audit-log` | Dialihkan ke `/pending` |
| Oyabun menyetujui pendaftaran (pilih jabatan Aniki) | Lulus |
| Oyabun menolak pendaftaran dengan alasan | Lulus |
| Alasan penolakan tampil di `/pending` | Lulus |
| Audit log mencatat persetujuan & penolakan | Lulus |
| Aniki ditolak RPC `approve_member` (HTTP 403) | Lulus |
| Anggota tidak bisa ubah `status`/`rank_id` sendiri (HTTP 403) | Lulus |
| `activity_logs` tidak bisa UPDATE/DELETE oleh siapa pun (HTTP 403) | Lulus |
| Anggota hanya membaca profil sendiri; direktori aktif non-sensitif | Lulus |
| Aniki tanpa `audit.read` melihat 0 baris log | Lulus |

## Cara menghapus akun uji

Lewat SQL Editor (jalankan sebagai admin):

```sql
-- Menghapus auth user juga menghapus profilnya (ON DELETE CASCADE).
-- activity_logs tetap utuh karena actor_id tidak memakai foreign key.
delete from auth.users
where email in (
  'oyabun.test@jigokubara.test',
  'pending.test@jigokubara.test',
  'aniki.test@jigokubara.test'
);
```

Atau lewat **Authentication → Users** di dashboard Supabase.

Setelah menghapus akun Oyabun uji, jalankan ulang
`supabase/bootstrap_oyabun.sql` dengan email Oyabun yang sebenarnya agar kamu
tetap punya akses penuh.

## Membuat ulang akun uji

Skrip pengecekan membutuhkan akun di atas. Untuk membuat ulang, gunakan
Admin API dengan secret key:

```bash
curl -X POST "https://<project-ref>.supabase.co/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "oyabun.test@jigokubara.test",
    "password": "Jigokubara#2026!Test",
    "email_confirm": true,
    "user_metadata": { "ic_name": "Renji Oyabun", "username": "oyabun_test" }
  }'
```

Lalu jadikan Oyabun:

```sql
update public.profiles
set status = 'active',
    rank_id = (select id from public.ranks where name = 'Oyabun'),
    approved_at = now()
where username = 'oyabun_test';
```

## Perintah pengecekan

```bash
npm run check:supabase   # koneksi, tabel, seed, RPC
npm run check:security   # RLS & RPC terhadap akun uji di atas
npm run test:db          # uji logika database offline (PGlite)
```