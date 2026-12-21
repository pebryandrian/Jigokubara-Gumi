# Panduan Serah Terima Proyek (Handover)

Dokumen ini menjelaskan cara menyerahkan aplikasi **Jigokubara-Gumi** kepada
orang lain agar bisa dilanjutkan (kode, database, deploy, dan data).

> **Prinsip keamanan:** `SUPABASE_SERVICE_ROLE_KEY` setara dengan kunci penuh
> database (melewati semua RLS). Jangan pernah dikirim lewat chat, commit, atau
> screenshot. Serahkan lewat password manager atau biarkan penerima mengambil
> ulang dari dashboard Supabase. `.env.local` tidak pernah ikut ke Git.

---

## 1. Daftar aset yang terlibat

| Aset | Lokasi saat ini | Isi |
|---|---|---|
| Kode sumber | GitHub `pebryandrian/Jigokubara-Gumi` (publik, branch `main`) | Next.js 16 + TypeScript + Supabase |
| Hosting | Vercel, proyek `jigokubara-gumi` (akun `pebry-andrian`), region fungsi `hnd1` | https://jigokubara-gumi.vercel.app |
| Database & Auth & Storage | Supabase proyek ref `ftiqhrlwesbqirkzuzvi` (region `ap-northeast-1`) | Tabel, RPC, RLS, bucket privat `bukti` dan `arsip`, akun anggota |
| Variabel environment | Vercel (production/preview/development) dan `.env.local` di komputer lama | lihat bagian 4 |
| Domain | `jigokubara-gumi.vercel.app` (subdomain bawaan Vercel, ikut proyek) | tidak ada domain kustom |

Tidak ada layanan lain (tidak ada server sendiri, cron, Redis, atau webhook
Discord). Aplikasi hanya butuh ketiga layanan di atas.

---

## 2. Opsi A — Pindahkan kepemilikan (paling mudah, data ikut)

Cocok bila penerima ingin langsung melanjutkan dengan data yang sudah ada.
Urutan yang disarankan:

### 2.1 GitHub (kode)

1. Penerima membuat akun GitHub (bila belum ada).
2. Buka repo → **Settings → General → Danger Zone → Transfer ownership**.
3. Isi username GitHub penerima, ketik nama repo untuk konfirmasi.
4. Penerima membuka email/notifikasi GitHub dan menekan **Accept**.
5. Setelah pindah, URL repo berubah menjadi
   `github.com/<penerima>/Jigokubara-Gumi`. Perbarui `git remote` di komputer
   mana pun yang masih dipakai.

Alternatif tanpa transfer: **Settings → Collaborators → Add people** (penerima
jadi kolaborator dengan akses tulis). Cocok untuk sementara, tetapi repo tetap
milik akun lama.

### 2.2 Supabase (database, auth, storage)

Penerima harus punya **organisasi** Supabase (buat gratis di dashboard).

1. Buka dashboard Supabase → pilih organisasi → menu proyek → opsi
   **Transfer project** (pada sebagian versi: **Project Settings → General →
   Transfer project**).
2. Pilih organisasi tujuan milik penerima, lalu konfirmasi.
3. Penerima menerima email undangan transfer dan menekannya.
4. Setelah pindah, penerima menjadi **Owner** proyek. Semua tabel, RPC, RLS,
   bucket Storage (`bukti`, `arsip`), akun Auth, dan data transaksi ikut pindah
   utuh. Project URL dan anon key **tidak berubah** (masih
   `https://ftiqhrlwesbqirkzuzvi.supabase.co`), sehingga Vercel tetap jalan
   tanpa mengubah env.

Alternatif: **undang penerima sebagai anggota organisasi dengan peran Owner**
(Organization → Members → Invite). Lebih cepat, tetapi akses lama masih
melekat sampai dikeluarkan.

### 2.3 Vercel (hosting)

1. Penerima membuat akun/team Vercel.
2. Di akun lama: buka proyek `jigokubara-gumi` → **Settings → General →
   Transfer Project** → pilih akun/team penerima.
3. Penerima menerima dan menyelesaikan transfer.
4. Environment variables dan domain `jigokubara-gumi.vercel.app` ikut pindah.
   Perhatikan: nilai `SUPABASE_SERVICE_ROLE_KEY` yang disimpan sebagai
   *sensitive* tidak bisa dibaca ulang. Bila perlu menggantinya, ambil ulang
   dari Supabase → Project Settings → API lalu timpa di Vercel.
5. Hubungkan repo GitHub penerima di **Settings → Git** agar push ke `main`
   otomatis deploy (saat ini deploy masih manual lewat `vercel --prod` karena
   integrasi GitHub belum tersambung).

### 2.4 Setelah pindah: cabut akses lama

- Vercel: `vercel logout` di komputer lama, lalu hapus sesi di dashboard.
- GitHub: lepas token/credential lama dari Windows Credential Manager
  (Control Panel → Credential Manager → Windows Credentials → `git:https://github.com`).
- Supabase: pastikan akun lama sudah bukan anggota organisasi proyek. Bila
  sebelumnya pernah membuat Personal Access Token, cabut di
  **Account → Access Tokens**.
- Jika penerima ingin kunci baru: **Supabase → Project Settings → API →
  rotate/regenerate** service role key, lalu perbarui di Vercel dan `.env.local`
  penerima. Anon key boleh tetap.
- Hapus folder proyek dan `.env.local` dari komputer lama bila sudah tidak
  dipakai.

---

## 3. Opsi B — Penerima mulai dengan akun sendiri (tanpa memindahkan akun)

Cocok bila pemilik lama ingin tetap memegang akun Vercel/Supabase, atau
penerima ingin database baru.

1. **GitHub:** transfer repo (bagian 2.1) atau penerima fork/import repo.
2. **Supabase baru:** penerima membuat proyek baru (region disarankan
   `ap-northeast-1`/Tokyo agar dekat dengan Vercel `hnd1`), lalu menjalankan
   seluruh isi `supabase/apply_all.sql` di **SQL Editor**. Migrasi sudah
   membuat seed, bucket `bukti`/`arsip`, policy storage, dan seluruh RPC.
3. **Auth:** isi **Site URL** dan **Redirect URLs** sesuai domain Vercel baru
   (bagian 5).
4. **Vercel baru:** import repo GitHub penerima, isi environment variables
   (bagian 4), arahkan fungsi ke region `hnd1` (`vercel.json`), lalu deploy.
5. **Data lama (opsional):** bila data transaksi/akun ingin dibawa, ekspor dari
   proyek lama lewat **Database → Backups / pg_dump** lalu impor ke proyek
   baru, atau minta bantuan agen untuk memindahkan tabel secara berurutan.
   Jangan jalankan `supabase/reset_data.sql` di database yang datanya ingin
   dipertahankan.
6. **Bootstrap Oyabun:** daftarkan akun pertama di `/register`, lalu jalankan
   `supabase/bootstrap_oyabun.sql` dengan email akun tersebut (lihat README
   bagian 4.4).

---

## 4. Variabel environment

Ambil dari Supabase → **Project Settings → API**.

| Nama | Nilai | Catatan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://ftiqhrlwesbqirkzuzvi.supabase.co` | boleh diketahui publik |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable/anon key proyek | boleh diketahui publik |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret/service_role key | **rahasia**, hanya server |
| `NEXT_PUBLIC_SITE_URL` | `https://jigokubara-gumi.vercel.app` (produksi) / `http://localhost:3000` (lokal) | tanpa garis miring di akhir |
| `NEXT_PUBLIC_ENABLE_DISCORD_AUTH` | `false` (opsional) | hanya mengatur tampilan tombol |

Lokal: salin `.env.example` menjadi `.env.local`, isi nilainya, lalu
`npm install` dan `npm run dev`.

Vercel: isi untuk production, preview, dan development. Jangan pernah memakai
awalan `NEXT_PUBLIC_` untuk service role key.

---

## 5. Konfigurasi Supabase Auth

Di **Authentication → URL Configuration**:

- **Site URL:** `https://jigokubara-gumi.vercel.app` (ganti bila domain baru)
- **Redirect URLs:**
  - `https://jigokubara-gumi.vercel.app/**`
  - `http://localhost:3000/**`

Tanpa daftar Redirect URLs, Supabase mengabaikan `redirectTo` dan selalu
kembali ke Site URL.

---

## 6. Hal yang dikerjakan manual (tidak otomatis)

- **Migrasi database** dijalankan manual di Supabase SQL Editor (tidak ada
  Supabase CLI/psql di lingkungan pengembangan sebelumnya). Selalu jalankan
  `supabase/apply_all.sql` atau file migrasi terbaru setelah pull. Migrasi
  terakhir: `0053` (`20261210005300_profile_notifications.sql`). Jalankan
  `npm run check:migrations` untuk melihat migrasi yang belum dijalankan; bila
  ada yang tertinggal, jalankan seluruh `supabase/apply_all.sql` di SQL Editor.
- **Deploy Vercel** masih manual (`vercel --prod`) sampai repo GitHub
  dihubungkan di Settings → Git.
- **Pembersihan Storage** (`bukti`, `arsip`) tidak ikut `reset_data.sql`;
  kosongkan lewat menu Storage dashboard.

---

## 7. Checklist verifikasi setelah serah terima

- [ ] `npm install`, `npm run typecheck`, `npm run lint`, `npm run test`
      (semua suite lulus, termasuk `test:db` yang menjalankan 53 migrasi di
      PGlite).
- [ ] `npm run build` lulus.
- [ ] `vercel --prod` (atau push ke `main` bila Git sudah tersambung) sukses.
- [ ] Buka https://jigokubara-gumi.vercel.app → login akun Oyabun berhasil.
- [ ] `/persetujuan`, `/brankas`, `/deposits`, `/crafting`, `/transactions`
      terbuka tanpa error.
- [ ] Upload satu bukti gambar di dialog deposit → tersimpan di bucket
      `bukti` dan tampil di riwayat.
- [ ] Jalankan `npm run test:db` bila ada migrasi baru.
- [ ] Akun/akses lama sudah dicabut (bagian 2.4).

---

## 8. Referensi

- `README.md` — instalasi, migrasi, fitur, deploy.
- `docs/ASSUMPTIONS.md` — keputusan desain dan aturan bisnis per fase.
- `docs/TESTING.md` — uji otomatis dan checklist manual.
- `supabase/apply_all.sql` — gabungan seluruh migrasi (53 berkas).
- `supabase/bootstrap_oyabun.sql` — menjadikan akun pertama Oyabun.
- `supabase/reset_data.sql` — mengosongkan data transaksi & akun (hati-hati!).
