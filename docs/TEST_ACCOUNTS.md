# Akun Uji

## Kondisi saat ini

Sejak `supabase/reset_data.sql` dijalankan pada Desember 2026, database live
**tidak lagi berisi akun uji**. Seluruh akun di `auth.users` dihapus dan diganti
akun anggota sungguhan. Dokumen ini dulu mencantumkan akun
`oyabun.test@jigokubara.test` dan kawan-kawan; akun-akun itu **sudah tidak ada**
dan jangan dipakai lagi.

Aplikasi produksi hanya boleh berisi akun asli anggota. Untuk pengujian,
buat akun sementara lalu hapus kembali setelah selesai.

## Uji otomatis yang tidak butuh akun nyata

```bash
npm run test             # CSV, tanggal, stok, PCS, amunisi, redirect,
                         # preorder, pemasukan, hutang, lalu db-test (PGlite)
npm run test:db          # khusus uji database offline + bootstrap + reparasi
npm run typecheck
npm run lint
npm run build
```

`test:db` menjalankan seluruh migrasi di PGlite (in-memory) dengan akun uji
bawaan skrip, jadi tidak menyentuh Supabase live.

## Cek migrasi live

```bash
npm run check:migrations
```

Membaca `.env.local` (butuh `NEXT_PUBLIC_SUPABASE_URL` dan
`SUPABASE_SERVICE_ROLE_KEY`) lalu memeriksa kolom/tabel penanda setiap migrasi
setelah `0024`. Keluar dengan kode 1 dan mencantumkan file migrasi yang belum
dijalankan bila ada yang tertinggal.

## Membuat akun uji sementara

Buat lewat **Supabase → Authentication → Users → Add user** (centang
*Auto Confirm User*), lalu aktifkan profilnya di SQL Editor:

```sql
update public.profiles
set status = 'active',
    rank_id = (select id from public.ranks where name = 'Waka'),
    approved_at = now()
where username = '<username-akun-baru>';
```

Atau lewat Admin API:

```bash
curl -X POST "https://<project-ref>.supabase.co/auth/v1/admin/users" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "uji.sementara@contoh.test",
    "password": "KataSandiSementara#1",
    "email_confirm": true,
    "user_metadata": { "ic_name": "Uji Sementara", "username": "uji_sementara" }
  }'
```

> Akun uji tetap tercatat di audit log (`actor_id` tanpa foreign key) walau
> akunnya dihapus. Jangan memakai akun uji untuk transaksi yang harus utuh.

## Menghapus akun uji

Lewat SQL Editor:

```sql
-- Menghapus auth user juga menghapus profilnya (ON DELETE CASCADE).
delete from public.profiles where username = 'uji_sementara';
delete from auth.users where email = 'uji.sementara@contoh.test';
```

Atau lewat **Authentication → Users** di dashboard Supabase. Data transaksi
milik akun uji (order, setoran, crafting, dll.) harus dihapus terpisah bila
ingin bersih total; `supabase/reset_data.sql` menghapus semuanya sekaligus
(hati-hati: semua akun asli ikut terhapus).

Setelah akun uji dihapus, pastikan akun Oyabun asli masih aktif. Bila tidak,
jalankan `supabase/bootstrap_oyabun.sql` dengan email Oyabun yang sebenarnya.

## Skrip lama

`scripts/check-security.mjs` dan `scripts/check-supabase.mjs` ditulis untuk
lingkungan pengembangan Fase 1 dan mengharapkan akun uji lama yang sudah tidak
ada. Keduanya tidak dipakai di alur kerja saat ini; `npm run test` dan
`npm run check:migrations` menggantikannya.
