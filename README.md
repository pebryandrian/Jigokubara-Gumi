# Jigokubara-Gumi

Sistem administrasi organisasi roleplay **Jigokubara-Gumi** untuk server
**FiveM Kotakita**. Aplikasi ini adalah buku catatan resmi yang dapat diaudit;
seluruh transaksi dan serah terima tetap dilakukan manual di dalam game.

**Status: Fase 14 — paket withdraw.** Berjalan di
**https://jigokubara-gumi.vercel.app**. Autentikasi (termasuk pemulihan kata
sandi), pendaftaran pending, jabatan & permission, kerangka layout, manajemen
anggota, audit log, **katalog brankas, stok, riwayat stok**,
**deposit/withdraw dengan reservasi stok**, **brankas uang dua saldo**,
**setoran wajib dan pendapatan anggota**, **pengumuman internal dan arsip
dokumen**, **master data dan pengaturan organisasi**, **crafting dengan
persetujuan Waka**, **ekspor CSV dan ringkasan statistik dashboard**, serta
**stok dalam pcs dengan harga per paket**, **paket withdraw** (PAKET PYTHON,
PAKET SMG MK2, FULL SET), **Bisnis antar kelompok** (barter barang, tambah
uang Uang Putih/Merah), dan **mata uang $KK** sudah berfungsi.

---

## 1. Stack

| Lapisan | Teknologi |
|---|---|
| Framework | Next.js 16.5 (App Router, TypeScript strict, Turbopack) |
| Styling | Tailwind CSS v4 + shadcn/ui (Radix), tema Japanese Dark Luxury |
| Database & Auth | Supabase (PostgreSQL, Auth, RLS, RPC) via `@supabase/ssr` |
| Validasi & Form | Zod 4 + react-hook-form |
| Ikon & Notifikasi | lucide-react, sonner |
| Pengujian | PGlite + skrip Node (unit/DB), Playwright (E2E Chromium) |
| Deploy | Vercel |

Antarmuka 100% Bahasa Indonesia, dark mode saja, responsif desktop/ponsel.

---

## 2. Struktur Proyek

```
jigokubara-gumi/
├── src/proxy.ts                     # refresh sesi + proteksi rute (Next 16)
├── public/images/                   # logo & pola seigaiha/asanoha
├── supabase/
│   ├── migrations/                  # 55 migrasi berurutan
│   ├── apply_all.sql                # gabungan migrasi untuk SQL Editor
│   ├── seed.sql                     # seed idempoten (opsional, migrasi sudah seed)
│   ├── reset_data.sql               # reset data & akun (aplikasi siap pakai)
│   └── bootstrap_oyabun.sql         # jalankan manual untuk Oyabun pertama
├── scripts/
│   ├── db-test.mjs                  # uji RLS/RPC/trigger dengan PGlite
│   └── bootstrap-test.mjs           # uji bootstrap + seed idempoten
├── docs/
│   ├── ASSUMPTIONS.md               # asumsi & keputusan
│   └── TESTING.md                   # checklist pengujian
└── src/
    ├── app/
    │   ├── (auth)/login|register|pending
    │   ├── (dashboard)/...          # seluruh halaman internal
    │   ├── auth/callback/           # OAuth / email confirmation
    │   └── auth-error/              # fail closed
    ├── components/{ui,layout,auth,organization}
    ├── constants/                   # navigasi, permission, status
    ├── hooks/                       # hook client (debounce)
    ├── lib/{supabase,permissions,validations,...}
    ├── services/                    # query server (profil, audit)
    └── types/
```

Alias `@/*` mengarah ke `src/*`.

---

## 3. Menjalankan Secara Lokal

### Prasyarat

- Node.js **20.9+** (disarankan 22/24)
- npm
- Proyek Supabase (cloud atau lokal)

### Instalasi

```bash
cd jigokubara-gumi
npm install
```

Salin environment:

```bash
# Windows PowerShell
Copy-Item .env.example .env.local

# macOS / Linux
cp .env.example .env.local
```

Isi `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
NEXT_PUBLIC_SITE_URL=http://localhost:3000
NEXT_PUBLIC_ENABLE_DISCORD_AUTH=false
# Opsional: notifikasi antrean baru ke Discord (lihat bagian 7f)
DISCORD_WEBHOOK_URL=
DISCORD_MENTION_ROLE_ID=
```

> **Penting:** `SUPABASE_SERVICE_ROLE_KEY` hanya untuk server, tanpa awalan
> `NEXT_PUBLIC_`. File `.env.local` sudah di-ignore git.
>
> Project Supabase baru mungkin hanya menampilkan **Publishable key** dan
> **Secret key**. Gunakan Publishable key untuk `NEXT_PUBLIC_SUPABASE_ANON_KEY`
> dan Secret key untuk `SUPABASE_SERVICE_ROLE_KEY`. Keduanya setara dengan
> `anon`/`service_role` pada format lama.

Jalankan:

```bash
npm run dev
```

Buka <http://localhost:3000> → halaman pertama adalah **landing page publik**.
Tombol “Masuk ke Brankas” menuju `/login`; rute internal tetap memaksa login.

---

## 4. Menyiapkan Supabase

### 4.1 Buat proyek

1. Buat proyek di <https://supabase.com/dashboard>.
2. Buka **Project Settings → API / API Keys**.
3. Salin **Project URL**.
4. Salin **Publishable key** (atau **anon public** pada format lama) →
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
5. Salin **Secret key** (atau **service_role** pada format lama) →
   `SUPABASE_SERVICE_ROLE_KEY`. Jangan pernah dibagikan.

### 4.2 Jalankan migrasi

**Opsi A — sekali jalan (paling mudah).** Buka **SQL Editor → New query**, tempel
seluruh isi `supabase/apply_all.sql`, lalu klik **Run**. File tersebut adalah
gabungan berurutan dari seluruh migrasi dan sudah termasuk seed.

**Opsi B — jalankan migrasi satu per satu.** Jika lebih suka memeriksa tiap
langkah, jalankan file berikut **berurutan**:

1. `supabase/migrations/20261210000100_schema.sql`
2. `supabase/migrations/20261210000200_helpers.sql`
3. `supabase/migrations/20261210000300_rls.sql`
4. `supabase/migrations/20261210000400_rpc.sql`
5. `supabase/migrations/20261210000500_seed.sql`
6. `supabase/migrations/20261210000600_inventory.sql`
7. `supabase/migrations/20261210000700_inventory_rpc.sql`
8. `supabase/migrations/20261210000800_inventory_seed.sql`
9. `supabase/migrations/20261210000900_orders.sql`
10. `supabase/migrations/20261210001000_orders_rpc.sql`
11. `supabase/migrations/20261210001100_categories.sql`
12. `supabase/migrations/20261210001200_treasury.sql`
13. `supabase/migrations/20261210001300_treasury_rpc.sql`
14. `supabase/migrations/20261210001400_deposits.sql`
15. `supabase/migrations/20261210001500_deposits_rpc.sql`
16. `supabase/migrations/20261210001600_deposit_withdraw.sql`
17. `supabase/migrations/20261210001700_item_images.sql`
18. `supabase/migrations/20261210001800_prepare_weapons.sql`
19. `supabase/migrations/20261210001900_prepare_heavy_weapons.sql`
20. `supabase/migrations/20261210002000_proofs.sql`
21. `supabase/migrations/20261210002100_dual_prices.sql`

Migrasi terakhir sudah menjalankan seed. `supabase/seed.sql` idempoten dan boleh
dijalankan ulang bila perlu.

**Opsi C — Supabase CLI.**

```bash
npx supabase@latest login
npx supabase@latest link --project-ref <project-ref>
npx supabase@latest db push
```

Seed sudah termasuk dalam migrasi `..._seed.sql`. Jika memakai `supabase db
reset` secara lokal (butuh Docker), seed juga dapat dijalankan manual.

### 4.3 Konfigurasi Auth

Di **Authentication → URL Configuration**:

- **Site URL:** `http://localhost:3000` (produksi: domain Vercel)
- **Redirect URLs:**
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/auth/confirm`
  - `https://<domain-produksi>/auth/callback`
  - `https://<domain-produksi>/auth/confirm`

`/auth/confirm` hanya dipakai bila template email *Reset Password* diubah ke
bentuk `token_hash` (lihat bagian 6). Bila tetap memakai template bawaan,
cukup `/auth/callback`.

Di **Authentication → Providers → Email**:

- Untuk produksi, aktifkan konfirmasi email dan atur SMTP.
- Untuk pengembangan cepat, konfirmasi email boleh dinonaktifkan agar
  registrasi langsung mendapat sesi.

**Discord (opsional):**

1. Aktifkan provider Discord di Supabase dan isi Client ID/Secret dari Discord
   Developer Portal.
2. Callback URL Discord: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. Set `NEXT_PUBLIC_ENABLE_DISCORD_AUTH=true` di environment.
4. Tanpa flag tersebut, tombol Discord tidak dirender.

### 4.4 Bootstrap Oyabun pertama

Tidak ada akun Oyabun otomatis. Lakukan sekali:

1. Daftarkan akun lewat `/register` dan **konfirmasi emailnya** (atau buat user
   lewat *Authentication → Users*).
2. Buka `supabase/bootstrap_oyabun.sql`, ganti:
   ```sql
   v_email text := 'email-akun-anda@example.com';
   ```
3. Jalankan seluruh isi file di **SQL Editor**.
4. Logout lalu login kembali. Akun kini `active` dengan rank **Oyabun** dan
   seluruh permission.

Script bersifat idempoten dan menulis satu baris audit log
`bootstrap.oyabun` setiap kali dijalankan.

### 4.5 Reset data menjadi aplikasi siap pakai

Menjelang pemakaian nyata, data hasil pengujian dapat dibersihkan sekaligus:

1. Buka **SQL Editor → New query**.
2. Tempel seluruh isi `supabase/reset_data.sql`, lalu klik **Run**.
3. Daftarkan akun Oyabun lewat `/register`, lalu jalankan
   `supabase/bootstrap_oyabun.sql` (bagian 4.4).

Yang dihapus: seluruh order, setoran, payroll, transaksi brankas uang, riwayat
stok (stok kembali 0), permintaan crafting, transaksi bisnis, pengumuman,
arsip, audit log, seluruh profil, dan seluruh akun `auth.users`.

Yang dipertahankan: katalog barang & harga, paket/bundle, resep crafting,
aturan setoran wajib, jabatan & permission, serta pengaturan organisasi.

Berkas bukti di Supabase Storage (bucket `bukti` dan `arsip`) tidak ikut
terhapus oleh SQL; kosongkan lewat **Storage** di dashboard atau minta agen
menghapusnya lewat Storage API.

Skrip berjalan dalam satu transaksi (gagal di tengah = tidak ada perubahan)
dan idempoten.

**Peringatan:** skrip ini menghapus semua akun. Jangan dijalankan setelah
aplikasi dipakai anggota sungguhan.

---

## 5. Hak Akses & Permission

### Rak akses

| Rute | Akses |
|---|---|
| `/` | Publik — landing page (anggota aktif dialihkan ke `/dashboard`) |
| `/login`, `/register` | Publik |
| `/dashboard`, `/ringkasan`, `/brankas`, `/order`, `/po`, `/po/daftar`, `/deposits`, `/payroll`, `/announcements` | Anggota aktif |
| `/ringkasan-keuangan` | `orders.review` atau `deposits.review` |
| `/kelola` | `catalog.manage` atau `inventory.manage` |
| `/treasury`, `/transactions` | `treasury.read` |
| `/persetujuan` | `orders.review` atau `deposits.review` (tab menyesuaikan izin) |
| `/organization` | `members.manage` atau Oyabun (aksi tetap hanya Oyabun) |
| `/master`, `/settings` | Oyabun |
| `/audit-log` | `audit.read` |
| `/archives` | `archives.manage` |

Pemeriksaan dilakukan **di middleware (status sesi/profil), layout server, dan
halaman server**. Menu yang disembunyikan hanya kosmetik; akses langsung ke URL
tetap ditolak di server. Aksi sensitif diperiksa ulang di RPC database.

### Tiga jabatan (sesuai PRD v2)

| Jabatan | Peran | Permission |
|---|---|---|
| **Oyabun** | Pemilik organisasi | Seluruh 15 permission (otomatis) |
| **Waka** | Pengelola operasional | 11 permission: `inventory.read`, `inventory.manage`, `catalog.manage`, `treasury.read`, `treasury.write`, `orders.review`, `deposits.review`, `deposits.rules`, `payroll.pay`, `archives.manage`, `announcements.manage` |
| **Aniki** | Anggota | 2 permission: `inventory.read`, `treasury.read` |

Waka **tidak** mendapat `members.approve`, `members.manage`, `settings.manage`,
`audit.read`. Aniki hanya dapat melihat katalog dan brankas; membuat order,
mengirim setoran, dan melihat pendapatan sendiri tidak memerlukan permission
khusus (cukup status aktif).

> Catatan migrasi: pada Fase 1, Aniki memegang 9 izin operasional. Sejak
> migrasi `0008`, izin tersebut dipindahkan ke jabatan Waka agar sesuai PRD v2.

### Matriks tindakan

| Tindakan | Oyabun | Waka | Aniki |
|---|---|---|---|
| Setujui/tolak pendaftaran | Ya | Tidak | Tidak |
| Ubah jabatan/status anggota | Ya | Tidak | Tidak |
| Lihat katalog & stok | Ya | Ya | Ya |
| Tambah/ubah barang & kategori | Ya | Ya | Tidak |
| Restock & koreksi stok | Ya | Ya | Tidak |
| Deposit / withdraw barang | Ya | Ya | Ya |
| ACC/tolak/selesaikan permintaan withdraw | Ya | Ya (bukan milik sendiri) | Tidak |
| Lihat treasury & transaksi | Ya | Ya | Ya |
| Catat pemasukan/pengeluaran/setoran | Ya | Ya | Tidak |
| Ajukan penarikan | Ya | Ya | Ya |
| Setujui/tolak penarikan | Ya | Tidak | Tidak |
| Atur aturan setoran wajib | Ya | Ya | Tidak |
| Lapor setoran | Ya | Ya | Ya |
| Verifikasi setoran | Ya | Ya (bukan milik sendiri) | Tidak |
| Bayar pendapatan | Ya | Ya (bukan milik sendiri) | Tidak |
| Lihat audit log | Ya | Tidak | Tidak |
| Ubah pengaturan | Ya | Tidak | Tidak |

---

## 6. Alur Autentikasi

1. **Registrasi** (`/register`): nama IC, username, email, password + konfirmasi.
   Data disimpan ke `auth.users`; trigger database membuat `profiles` berstatus
   `pending`, tanpa rank.
2. **Pending** (`/pending`): menampilkan status, data pendaftaran, dan alasan bila
   ditolak/ditangguhkan. Hanya halaman ini yang dapat diakses akun nonaktif.
3. **Login** (`/login`): email + password, opsional Discord. Setelah login:
   - `active` → `/dashboard`
   - `pending`/`rejected`/`suspended` → `/pending`
4. **Proteksi**: middleware dan layout server memeriksa sesi + status profil.
   Gagal baca = akses ditolak (`/auth-error`, fail closed).
5. **Logout**: `supabase.auth.signOut()` lalu kembali ke `/login`.
6. **Lupa kata sandi** (`/lupa-sandi` → tautan email → `/atur-ulang-sandi`):
   - Permintaan tautan memakai `resetPasswordForEmail` dan **selalu** menjawab
     dengan pesan umum, sehingga tidak bisa dipakai menebak email terdaftar.
   - Supabase mengirim token di **fragmen URL** (`#access_token=…&type=recovery`).
     Fragmen tidak pernah sampai ke server, jadi middleware tidak bisa
     memprosesnya. `RecoveryCatcher` (dipasang di root layout) membaca fragmen
     di peramban, menyimpan sesi, lalu memuat ulang ke `/atur-ulang-sandi`.
     Karena itu tautan tetap berfungsi walau mendarat di halaman mana pun,
     termasuk saat Supabase mengabaikan `redirectTo` dan memakai Site URL.
   - Tautan **tidak** boleh diarahkan lewat `router.replace`: navigasi RSC
     dapat berjalan sebelum cookie sesi tersimpan sehingga server melihat
     pengguna tanpa sesi dan halaman tampil kosong. Gunakan muat ulang penuh.
   - Jalur alternatif bila template email diubah: `/auth/callback` (PKCE) atau
     `/auth/confirm` dengan
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/atur-ulang-sandi`.
   - Karena fragmen tidak terlihat server, permintaan pertama ke
     `/atur-ulang-sandi` selalu tampak "tanpa sesi". `RecoveryGate` menunggu
     sebentar agar `RecoveryCatcher` menyimpan sesi lalu memuat ulang halaman;
     bila memang tidak ada token, pengguna diarahkan ke `/lupa-sandi`.
   - `/atur-ulang-sandi` hanya bisa dibuka dengan sesi pemulihan; tanpa sesi
     dialihkan ke `/lupa-sandi`. Setelah sandi tersimpan, sesi diakhiri dan
     pengguna diarahkan ke `/login?pesan=sandi`.
   - Akun `pending`/`suspended` tetap dapat memulihkan sandi; status profil
     tidak berubah.

Rate limit dasar: 5 login / 15 menit (IP+email), 5 registrasi / jam (IP),
3 permintaan atur ulang sandi / jam (IP+email).
Bersifat in-memory per instance (lihat `docs/ASSUMPTIONS.md`).

---

## 7. Fitur Fase 1

- Tema **Japanese Dark Luxury**: ungu gelap, garis emas, Cinzel + Inter, pola
  seigaiha/asanoha, status berwarna konsisten, `Money`, `StatusBadge`,
  `GoldDivider`, `PageHeader`, `EmptyState`.
- Layout dashboard desktop (sidebar) dan ponsel (sheet/drawer), menu sesuai izin.
- `/organization`:
  - Tab **Pendaftaran Menunggu**: setujui dengan memilih jabatan, atau tolak
    dengan alasan wajib.
  - Tab **Anggota**: cari, filter status, paginasi, ubah jabatan, ubah status.
  - Semua aksi lewat RPC atomik dan tercatat di `activity_logs`.
- `/audit-log`: tabel read-only dengan paginasi, detail before/after, responsif
  menjadi kartu di ponsel.
- `/dashboard`: kartu sambutan, jumlah anggota, pendaftaran pending (Oyabun),
  widget saldo Uang Putih/Merah (null → "Belum ditentukan"), antrean
  order/setoran dan aktivitas terbaru.
- Halaman placeholder bertema untuk seluruh modul fase berikutnya.
- Logo di login, sidebar, dan favicon.

## 7b. Fitur Fase 2 — Brankas

- `/brankas`: katalog barang dengan pencarian, filter kategori, filter status
  stok (tersedia/menipis/habis), urutan nama/harga/stok, ringkasan jumlah barang
  dan nilai stok, paginasi, serta tampilan kartu yang responsif.
- `/kelola`: tiga tab — **Barang**, **Kategori**, dan **Riwayat Stok**.
  - Tambah/ubah barang: nama, kategori, sub-kategori, satuan, isi paket, harga
    jual, harga setor, jenis uang (Uang Putih/Uang Merah), ambang stok, deskripsi,
    penanda wajib setor, penanda dapat dijual/diambil, dan status aktif.
  - Tambah/ubah kategori dengan urutan tampil dan status aktif.
  - Restock dan koreksi stok lewat dialog; koreksi wajib menyertakan alasan.
  - Riwayat stok menampilkan pelaku, waktu, jumlah bertanda, dan catatan.
- Stok **dihitung dari riwayat** (`item_stock`), bukan kolom yang bisa diubah.
- Setiap barang punya **ikon** dari `public/images/item-inventory`. Barang yang
  belum punya berkas gambar memakai ikon kategori. Lima barang Disnaker (Bulu
  Babi, Bulu Rubah, Kotoran Hewan, Pupuk, Serbuk Kayu) sengaja dibiarkan
  memakai ikon kategori karena jarang dipakai.
- Lambang organisasi memakai **WebP** (`jigokubara-logo.webp` 78 KB,
  `jigokubara-mark.webp` 14 KB). Sumber PNG aslinya dipindah ke
  `docs/sumber-gambar/` agar tidak ikut ter-deploy dan tidak pernah terunduh.
- Empat barang Attachment (EXTENDED PISTOL, EXTENDED SMG, SUPRESOR SMG,
  COMPENSATOR PYTHON) memakai ikon masing-masing sejak migrasi `0044`;
  sebelumnya keempatnya masih menampilkan ikon kategori (kunci pas).
- Katalog awal: 5 kategori (Disnaker, Barang Haram, Prepare, Attachment,
  Alat Rampok/Heist) dengan 59 barang.

## 7c. Fitur Fase 3 & 6 — Deposit/Withdraw

- `/brankas`: **hanya untuk melihat stok** — tanpa tombol aksi. Stok
  ditampilkan per **pcs** (isi paket dibaca dari `pack_contents`, mis.
  "100 Pcs" = 1 paket berisi 100 pcs). Barang Disnaker dan Barang Haram diberi
  penanda **Khusus deposit** dan menampilkan harga deposit; sisanya menampilkan
  harga jual.
- `/order` — **Deposit/Withdraw** (satu form untuk banyak barang):
  - Tiga tab: **Deposit**, **Barang Disnaker & Barham**, dan **Riwayat**.
  - Tab **Barang Disnaker & Barham** memuat barang kedua kategori tersebut yang
    sudah ditandai bisa dijual; selama belum ada, tab menampilkan keterangan
    bahwa barangnya masih khusus deposit.
  - Tautan lama `?tab=setor` diarahkan ke Deposit; `?tab=withdraw` dan
    `?tab=ambil` dialihkan ke menu **Withdraw Prepare**.
  - Daftar barang ringkas yang dapat dicentang di panel kiri; ringkasan,
    catatan, bukti, dan tombol kirim berada di panel kanan yang tetap terlihat
    (sticky).
  - Barang Prepare dapat punya **dua harga**: Uang Putih dan Uang Merah. Saat
    withdraw, pilih mata uang per barang dan totalnya dipisah otomatis.
  - **Catatan wajib** (minimal 5 karakter), mis. "Wd prepare perang lawan
    KKMC". Catatan ini yang dibaca Waka saat meninjau.
  - **Bukti screenshot opsional** (PNG/JPG/WEBP, maks. 5 MB) diunggah ke bucket
    privat `bukti`; Waka melihat pratinjaunya di halaman Persetujuan.
  - Satu kiriman deposit disimpan dengan `batch_id` yang sama untuk semua
    barangnya.
  - Panel **Pembayaran** ada di kedua mode:
    - **Withdraw**: pilih **Uang Putih/Uang Merah** lalu **Lunas/Hutang**
      (uangnya sudah/belum diterima organisasi).
    - **Deposit**: pilih **Lunas/Hutang** untuk nilai setoran — Lunas berarti
      uangnya sudah diterima anggota saat serah terima, Hutang berarti nilainya
      masuk antrean Pendapatan (Payroll).
  - Tab **Riwayat**: gabungan deposit dan withdraw, status, nilai, catatan,
    pratinjau bukti, alasan penolakan, serta tombol **Batalkan** untuk withdraw
    yang masih menunggu.
  - Tautan lama `?tab=setor` diarahkan ke tab Deposit; `?tab=ambil` dan
    `?tab=withdraw` dialihkan ke menu Withdraw Prepare.
- `/permintaan` — **dialihkan** ke `/persetujuan?tab=withdraw`.
- `/persetujuan` — antrean peninjauan gabungan untuk Waka/Oyabun, dua tab:
  - **Permintaan Withdraw**: tab Menunggu, Disetujui, Selesai, dan Semua.
    **ACC** mengurangi stok fisik dan menulis pergerakan stok; **Tolak**
    mewajibkan alasan dan melepas stok cadangan; **Selesai** menandai barang
    sudah diserahkan di dalam game.
  - **Verifikasi Setoran**: tab Menunggu, Diverifikasi, dan Semua.
    **Verifikasi** menambah stok brankas dan pendapatan anggota dalam satu
    transaksi; **Tolak** mewajibkan alasan tanpa mengubah stok. Setoran yang
    sudah diverifikasi diberi badge **Lunas**/**Hutang**; yang masih hutang
    punya tombol **Tandai lunas** untuk pembayaran tunai di luar Payroll.
  - Hanya tab yang izinnya dimiliki yang dapat dibuka; tab lain ditampilkan
    nonaktif. Keputusan atas permintaan/setoran milik sendiri dinonaktifkan.
  - Menu **Persetujuan** di sidebar menampilkan badge jumlah seluruh antrean
    yang belum diverifikasi sesuai izin akun; masing-masing tab di halaman
    Persetujuan juga menampilkan jumlahnya.
- `/deposits/review` — **dialihkan** ke `/persetujuan?tab=setoran`.
- Reservasi: stok tercadang selama permintaan berstatus menunggu, sehingga
  `available_stock = physical_stock − reserved_stock`.
- Harga disimpan sebagai snapshot saat permintaan dibuat; perubahan harga
  katalog tidak mengubah riwayat lama.
- Barang khusus deposit ditolak saat di-withdraw lewat `create_order`; barang
  jualan ditolak saat di-deposit lewat `submit_deposit`. Aturan ini ditegakkan
  di RPC.
- Rate limit 10 permintaan per menit per pengguna (in-memory per instance).

## 7d. Fitur Fase 4 — Treasury

- `/treasury`: dua kartu saldo (**Uang Putih** dan **Uang Merah**) beserta total
  masuk, total keluar, dan jumlah penarikan yang menunggu.
  - **Catat Transaksi** (izin `treasury.write`): pemasukan, setoran anggota, dan
    pengeluaran. Pratinjau saldo setelah dicatat; pengeluaran melebihi saldo
    ditolak.
  - **Ajukan Penarikan** (semua anggota aktif): berstatus menunggu sampai
    Oyabun memutuskan.
  - Panel **Penarikan Menunggu** dengan tombol Setujui/Tolak khusus Oyabun;
    pengaju dapat membatalkan pengajuannya sendiri.
  - Delapan transaksi terbaru lintas akun.
- `/transactions`: buku besar lengkap dengan filter akun, jenis, dan status,
  paginasi, pencarian pelaku, dan alasan penolakan. Pemasukan yang dicatat
  otomatis dari withdraw diberi badge **Otomatis**.

### Pemasukan withdraw otomatis (migrasi `0046`)

Saldo bertambah **saat pembayaran withdraw selesai**, bukan saat barang
diserahkan:

- Order **lunas** saat diajukan → pemasukan dicatat begitu Waka menyetujui (ACC).
- Order **hutang** → belum menambah saldo. Pemasukan dicatat saat Waka menekan
  **Tandai lunas** di `/persetujuan`.
- Order **ditolak/dibatalkan** tidak pernah menambah saldo.
- `total_bersih` masuk ke **Uang Putih**, `total_kotor` ke **Uang Merah**; satu
  order campuran menghasilkan dua baris, satu per akun.
- Satu order maksimal satu baris per akun (indeks unik), jadi ACC berulang atau
  "Tandai lunas" dua kali tidak menggandakan saldo.
- Withdraw yang sudah lewat **tidak diisi ulang**; pencatatan berlaku untuk
  withdraw berikutnya. Karena itu **jangan** mencatat pemasukan withdraw yang
  sama lewat Catat Transaksi lagi — akan terhitung dua kali.
- Transaksi otomatis tetap tunduk pada aturan buku besar: tidak bisa diubah atau
  dihapus. Koreksi dilakukan dengan transaksi baru.
- Dashboard: kartu Uang Putih/Uang Merah kini menampilkan saldo nyata dan row
  "Penarikan menunggu" berisi angka asli.

## 7e. Fitur Fase 5 — Setoran Wajib & Payroll

- `/deposits` (semua anggota aktif):
  - Kartu ringkasan: pendapatan belum dibayar, sudah dibayar, dan jumlah setoran
    menunggu verifikasi.
  - **Progres periode berjalan** per barang wajib: target, terverifikasi,
    menunggu, persentase, tenggat, dan status (`Terpenuhi`, `Kurang`, `Belum
    mulai`, `Terlambat`).
  - Tombol **Lapor** membuka dialog berisi harga setor, nilai setoran,
    pilihan **Lunas/Hutang**, dan **bukti screenshot opsional** (PNG/JPG/WEBP,
    maks. 5 MB) yang diunggah ke bucket privat `bukti`.
  - Riwayat setoran pribadi beserta pratinjau bukti, alasan penolakan, dan
    status bayarnya. Waka melihat bukti yang sama di `/persetujuan?tab=setoran`.
  - Waka/Oyabun dapat menambah dan mengubah aturan setoran lewat tombol **Atur**.
- `/persetujuan?tab=setoran` (izin `deposits.review`):
  - Tab **Menunggu**, **Diverifikasi**, dan **Semua** dengan paginasi.
  - **Verifikasi** menambah stok brankas (`stock_movements` tipe `setoran`) dan
    menambah pendapatan anggota dalam satu transaksi.
  - **Tolak** mewajibkan alasan dan tidak mengubah stok maupun pendapatan.
  - Setoran terverifikasi berlabel **Lunas**/**Hutang**; yang hutang dapat
    ditandai **Tandai lunas** (bayar tunai di luar Payroll).
  - Setoran milik sendiri ditandai dan tombolnya dinonaktifkan.
- `/payroll`:
  - Anggota melihat pendapatan belum dibayar, sudah dibayar, dan setoran yang
    masih menunggu verifikasi.
  - Pemegang `payroll.pay` melihat **rekap semua anggota** dengan tombol
    **Bayar** yang menandai seluruh setoran terverifikasi **berstatus hutang**
    sebagai dibayar dan mengunci setorannya. Setoran yang sudah lunas tidak
    ikut terhitung lagi.
  - **Potong hutang otomatis (Fase 51):** dialog **Bayar** menampilkan rincian
    pendapatan bruto, hutang withdraw, potongan, dan **dibayar bersih**.
    Potongan aktif secara bawaan dan dapat dilepas lewat centang **Potong
    hutang withdraw**. Hutang Uang Putih hanya dipotong dari pendapatan Uang
    Putih, Uang Merah dari Uang Merah; order terlama dilunasi lebih dulu dan
    potongan boleh sebagian.
  - Riwayat pembayaran dengan pelaku, waktu, dan catatan; bila ada potongan,
    tampil nilai bruto, potongan hutang, dan **dibayar bersih**.
- Dashboard: row "Setoran menunggu" (pengelola) atau "Pendapatan saya"
  (anggota) berisi angka nyata.

## 7f. Fitur Fase 7 — Arsip & Pengumuman

- `/announcements` (semua anggota aktif):
  - Daftar pengumuman terbaru; yang **disematkan** tampil paling atas dengan
    penanda khusus dan latar emas.
  - Pencarian judul/isi, kartu berisi penulis, waktu terbit, dan penanda
    "diperbarui".
  - Pemegang `announcements.manage` (Oyabun & Waka) dapat menerbitkan, mengubah,
    menyematkan, dan menghapus pengumuman lewat dialog.
  - Setiap perubahan masuk `activity_logs` (`announcement.create/update/delete`).
- `/archives` (izin `archives.manage`):
  - Kartu dokumen dengan judul, kategori (**Dokumen, Peraturan, Keuangan,
    Lainnya**), keterangan, nama berkas, ukuran, pengunggah, dan waktu unggah.
  - Pencarian judul/keterangan/nama berkas dan filter kategori.
  - Unggah/ganti berkas ke bucket privat `arsip` (maks 20 MB: PDF, Office,
    gambar, CSV, TXT, ZIP) lalu unduh lewat **signed URL** berlaku 1 jam.
  - Hapus dokumen ikut membersihkan berkas di storage.
  - Audit: `archive.upload`, `archive.update`, `archive.delete`.
- Dashboard: widget **Pengumuman** menampilkan 3 pengumuman teratas
  (tersemat lebih dulu) dengan tautan "Lihat semua".
- **Kepatuhan Anggota** (pemegang `deposits.review`): kartu di `/deposits`
  untuk periode berjalan — berapa anggota yang sudah memenuhi target tiap
  aturan aktif dan siapa yang belum (setoran menunggu verifikasi dihitung
  terpisah, setoran ditolak diabaikan).

- Pengumuman bisa ditandai **Popup** (migrasi `0052`): muncul sebagai dialog
  saat anggota membuka aplikasi (sekali per sesi browser; membuka tab baru
  menampilkannya lagi), satu per satu bila ada beberapa, dengan tombol
  **Berikutnya** dan **Mengerti**.

## 7f-a. Profil Saya & pemberitahuan (migrasi 0053)

- **`/profil`** (semua anggota aktif; dibuka dengan mengeklik kartu akun di
  bawah sidebar, avatar di header ponsel, atau langsung ke tautannya; tidak
  lagi di menu samping): **hanya ganti kata sandi** (perlu kata sandi saat
  ini; sandi baru harus berbeda). Nama IC dan username terkunci (migrasi
  `0054`); hanya Oyabun yang dapat mengoreksi akun lain.
- **Pemberitahuan** di `/ringkasan`: keputusan peninjau atas pengajuan milik
  sendiri (withdraw, crafting, setoran wajib, bisnis), dibandingkan dengan
  `profiles.notifications_seen_at`. Angka belum dibaca tampil di menu
  **Ringkasan Saya**; tombol **Tandai sudah dibaca** memanggil
  `mark_notifications_seen`.
- **`npm run check:migrations`**: memeriksa penanda tiap migrasi setelah `0024`
  di proyek live lewat REST API dan mencantumkan file yang belum dijalankan.
- **CI** (`.github/workflows/ci.yml`): `typecheck`, `lint`, `npm test`,
  `build`, dan E2E Playwright otomatis pada setiap push/PR ke `main`.
- **`npm run backup`**: menyalin seluruh tabel publik Supabase ke
  `backups/<waktu>/` (JSON per tabel + CSV tabel utama, folder di-.gitignore).
  Akun auth (email/sandi) dan berkas Storage tidak ikut. `-- --batal` untuk
  menghitung baris tanpa menulis berkas.
- **Segar otomatis**: halaman menyegarkan data tiap 30 detik selama tab terlihat
  (dan saat tab kembali aktif) tanpa reload penuh; dijeda bila ada dialog,
  popover, atau kolom isian yang sedang difokuskan.
- **Pengingat setoran** di dashboard: kartu "Setoran Wajib Belum Terpenuhi"
  tampil hanya bila aturan aktif periode berjalan belum dipenuhi.
- **PWA**: `manifest.ts`, ikon 192/512 di `/icons/`, service worker
  `public/sw.js` (tanpa cache data) → bisa dipasang ke layar utama HP.
- **Panduan peran**: tautan **Panduan** di footer sidebar membuka
  `/docs/panduan-peran.pdf` (salinan `docs/Panduan-Peran-Aniki-Waka-Oyabun.pdf`).
- **Notifikasi Discord**: webhook mengirim embed ke channel Discord untuk
  **antrean baru** (withdraw/preorder, laporan setoran wajib, laporan crafting,
  transaksi bisnis) dan **kabar kejadian**: keputusan (withdraw, setoran,
  crafting, bisnis disetujui/ditolak, lengkap dengan alasan penolakan),
  pendapatan dibayar, pelunasan withdraw, pengumuman baru, dan pendaftar
  anggota baru. Mention role (`DISCORD_MENTION_ROLE_ID`) hanya dipasang pada
  antrean baru, pendaftar baru, dan pesan uji. Atur `DISCORD_WEBHOOK_URL` (dan
  opsional `DISCORD_MENTION_ROLE_ID`) di environment server. Pengiriman
  berjalan setelah respons (`after`) sehingga tidak memperlambat anggota;
  kegagalan Discord tidak menggagalkan aksi. Tombol **Kirim pesan uji** ada di
  `/settings` (khusus Oyabun). Rekap otomatis mingguan/bulanan di bagian 7r.
  Rinciannya di `docs/ASSUMPTIONS.md` Fase 41, 43 & 44.
- **Tautan reset sandi oleh Oyabun**: `/organization` → Aksi (⋯) → **Tautan
  reset sandi** untuk anggota aktif. Lihat bagian 7q.
- **Verifikasi dua langkah (2FA) Oyabun**: `/profil` → kartu **Verifikasi dua
  langkah (2FA)** untuk mengaktifkan TOTP (Google Authenticator/Authy). Setelah
  aktif, login Oyabun wajib memasukkan kode 6 digit di `/verifikasi-2fa`. Lihat
  bagian 7s.

## 7g. Fitur Fase 8 - Master Data & Pengaturan

- `/master` (khusus Oyabun) dengan tiga tab:
  - **Ringkasan**: kartu barang aktif, aturan setoran, harga belum lengkap, dan
    barang tanpa gambar. Panel **Perlu dilengkapi** memisahkan harga jual Uang
    Putih, Uang Merah, dan harga setor yang masih kosong — masing-masing
    menyebutkan transaksi apa yang akan ditolak. Ada pintasan ke Kelola Barang
    dan peta "alur data acuan".
  - **Aturan Setoran**: tabel aturan (barang, target, periode, status) dengan
    dialog tambah/ubah yang sama seperti di `/deposits`; di ponsel berubah
    menjadi kartu.
  - **Referensi**: matriks **jabatan × izin** (3 jabatan, 15 izin) dengan
    penanda Oyabun selalu penuh, plus ringkasan kategori brankas.
- `/settings` (khusus Oyabun):
  - Form identitas organisasi: **nama, tagline, URL logo, kontak Discord**
    dengan validasi panjang dan skema URL (harus `/` atau `http(s)://`).
  - Nilai benar-benar dipakai UI: sidebar, header ponsel, dan footer membaca
    `organization_settings` sehingga perubahan langsung terlihat.
  - Ringkasan data (anggota aktif, pendaftaran menunggu, barang aktif, aturan
    setoran), info pengaturan sistem, dan pintasan ke Master Data/Audit Log.
- Migrasi `0024` menambah RPC `save_organization_settings` yang hanya boleh
  dipanggil pemegang `settings.manage`, menolak kunci asing, dan menulis audit
  log `settings.update` berisi before/after.

## 7h. Status pembayaran setoran (migrasi 0025)

Setoran menghasilkan nilai yang menjadi hak anggota. Nilai itu kini punya
status yang sama istilahnya dengan withdraw: **Lunas** atau **Hutang**.

- Anggota memilih status saat mengirim: panel **Pembayaran** di `/order` tab
  Deposit, dan pilihan yang sama di dialog **Lapor** pada `/deposits`.
- **Hutang** (bawaan) berarti nilainya belum dibayar → masuk antrean
  **Pendapatan/Payroll**.
- **Lunas** berarti uangnya sudah diterima tunai saat serah terima → tidak
  dihitung di pendapatan belum dibayar dan tidak ikut dibayar Payroll.
- Setoran terverifikasi menampilkan badge **Lunas**/**Hutang** di
  `/persetujuan?tab=setoran`; yang masih hutang punya tombol **Tandai lunas**
  untuk pembayaran tunai di luar Payroll (audit `deposit.settle`).
- Status lunas **tidak dapat dikembalikan** menjadi hutang lewat UPDATE
  langsung; trigger `protect_deposit` menolaknya.
- `pay_payroll` hanya membayar setoran berstatus hutang, dan
  `earnings_overview`/`unpaid_earnings` mengabaikan yang sudah lunas.
- Setoran yang **ditolak** tidak pernah dihitung di kartu **Sudah dibayar**
  (migrasi `0050`), termasuk setoran yang dikirim sebagai lunas lalu ditolak
  peninjau.
- Pembayaran setoran **otomatis mengurangi saldo brankas uang** (migrasi
  `0051`). Saat setoran sudah diverifikasi dan berstatus lunas — lewat
  verifikasi setoran lunas, tombol **Tandai lunas**, atau **Payroll** — satu
  transaksi `keluar` berstatus disetujui dicatat sebesar nilai setoran
  (Uang Putih untuk barang bersih, Uang Merah untuk barang kotor). Setoran
  menunggu/ditolak tidak mengurangi saldo, dan satu setoran tidak pernah
  dicatat dua kali.

## 7i. Fitur Fase 10 - Crafting

Menu `/crafting` punya tiga tab: **Lapor**, **Riwayat**, dan **Resep**.

**Crafting dilaporkan setelah dilakukan di dalam game (migrasi 0037).**
Resep hanya template bahan; hasil crafting tidak menentu karena bisa gagal.
Karena itu hasil tidak dihitung otomatis dari resep.

- Anggota crafting di dalam game lebih dulu. Bahan sudah terpakai di sana.
- Lalu anggota mengirim **laporan** di tab Lapor: satu laporan = **satu kali
  resep**. Jumlah bahan dan hasil resep sudah tetap dari resep, jadi anggota
  hanya mengisi **hasil jadi** yang benar-benar diperoleh (boleh **0** bila
  semua gagal). Bila hasil 0, catatan wajib diisi.
- Tidak ada input jumlah craft maupun jumlah pcs: keduanya sudah ditentukan
  resep, sehingga laporan tidak bisa dikalikan diam-diam.
- Selama menunggu, bahan **dicadangkan** (`reserved_stock`) supaya stok yang
  sudah terpakai di game tidak bisa diambil order lain.
- Waka/Oyabun memverifikasi di `/persetujuan?tab=crafting`. Saat disetujui,
  bahan dipotong **seluruhnya** dan **hasil nyata** masuk stok. Bila hasil 0,
  hanya pemotongan bahan yang dicatat. Penolakan melepas cadangan.
- `output_quantity` menyimpan hasil resep sebagai pembanding;
  `actual_output_quantity` adalah hasil nyata. Hasil di atas resep tetap
  diterima tetapi ditandai di antrean verifikasi.
- Resep hanya dikelola pemegang `catalog.manage`; peninjauan butuh
  `orders.review`.
- Jumlah bahan memakai satuan stok barang apa adanya (Pcs/Paket/Clip), bukan
  konversi pcs otomatis.
- Pemilih bahan memakai `ItemPicker` (popover + pencarian + grup kategori),
  bukan dropdown panjang.
- Laporan bisa menyertakan **bukti gambar** opsional (migrasi `0048`): unggah
  berkas atau tempel dengan Ctrl+V. Bukti tampil di riwayat dan antrean
  verifikasi.
- Urutan bahan di dialog resep dapat diubah dengan **drag** pegangan atau
  tombol naik/turun; posisinya disimpan di `order_index` (migrasi `0049`).

**Paket setoran.** `Paketan Tambang` tidak punya stok sendiri (`is_bundle`).
Saat setoran diverifikasi, stok yang masuk adalah komponennya: 21 Emas, 42 Besi,
56 Tembaga. Paket disembunyikan dari daftar stok dan pemilih resep, tetapi tetap
tampil saat setoran.

## 7i-b. Fitur Bisnis antar kelompok (migrasi 0038, cakupan 0041)

Menu `/bisnis` mencatat **barter dan jual-beli barang dengan kelompok lain**.
Satu transaksi punya dua arah sekaligus:

```
Keluar : 1.000 Pcs Paketan Singkong + 1.000 Pcs Paketan Borax
Masuk  : 2.000 Pcs Paketan Jamur
```

**Uang (migrasi 0042).** Bisnis tidak harus barter barang. Bagian **Uang**
punya tiga pilihan:

| Pilihan | Arti |
|---|---|
| Tanpa uang | Barter murni barang |
| Kita bayar | Uang keluar dari brankas uang, barang masuk ke stok |
| Kita terima | Barang keluar dari stok, uang masuk ke brankas uang |

- Jenis uang: **Uang Putih** atau **Uang Merah**, dengan nominal bebas.
- Saldo akun yang dipilih ditampilkan; bila "Kita bayar" melebihi saldo,
  pengajuan ditolak sejak awal (dan diperiksa ulang saat ACC).
- Saat ACC, uang dicatat sebagai transaksi brankas uang berstatus **disetujui**,
  sehingga saldo dan halaman `/transactions` ikut bergerak.
- Uang dapat digabung dengan barang, mis. menyerahkan barang plus uang untuk
  menyeimbangkan nilai.

- Tab **Ajukan** memilih kelompok mitra, lalu baris **Barang keluar** (kita
  serahkan) dan **Barang masuk** (kita terima). Keduanya bisa berisi beberapa
  jenis barang; maksimal 20 jenis per arah.
- Pemilih barang hanya memuat **Paketan Jamur, Paketan Singkong, Paketan
  Borax**, **seluruh barang kategori Prepare**, dan **seluruh barang kategori
  Attachment**. Rolex serta bahan mentah Barang Haram tidak ikut. Aturan ini
  ditegakkan di RPC lewat `business_item_allowed`, bukan hanya di antarmuka.
- **Nilai keluar/masuk** memakai harga deposit atau harga jual saat ini dibagi
  `pack_size` sebagai pembanding, bukan angka tagihan.
- Barang keluar langsung **dicadangkan** selama menunggu. Cadangan ikut
  mengurangi `available_stock`, sehingga order dan crafting tidak bisa memakai
  stok yang sudah dijanjikan ke mitra.
- Waka/Oyabun memverifikasi di `/persetujuan?tab=bisnis`. Saat disetujui, stok
  keluar dipotong (`business_out`) dan stok masuk ditambahkan (`business_in`)
  dalam satu transaksi. Penolakan atau pembatalan melepas cadangan.
- Tab **Riwayat** menampilkan transaksi milik sendiri beserta alasannya bila
  ditolak.

## 7i-c. Mata uang $KK

Seluruh harga di antarmuka ditulis dengan awalan **`$KK`**, mis.
`$KK490.000`. Awalan ini bukan sekadar hiasan: uang in-game Kotakita memang
disebut "dolar KK", dan menuliskan `$` saja membuat anggota ragu apakah angka
itu dolar biasa atau uang KK.

- Satu tempat definisi: `src/lib/currency.ts` (`CURRENCY_PREFIX`,
  `formatCurrency`, `formatCurrencyAmount`).
- Komponen `Money` memakai helper itu, sehingga setiap harga — kartu brankas,
  tabel katalog, order, setoran, pendapatan, brankas uang, transaksi, dan
  Bisnis — otomatis ikut.
- Pesan kesalahan saldo juga memakai `formatCurrency`, tidak lagi menempel
  `$` manual.
- Ekspor CSV tetap memakai angka mentah (tanpa `$KK`) supaya bisa diolah di
  Excel; kolomnya sudah jelas berisi harga.

## 7j. Fitur Fase 11 - Ekspor CSV & Dashboard Statistik

- **Ekspor CSV** tersedia di `/transactions`, `/persetujuan` (withdraw & setoran),
  `/order`, `/deposits`, `/payroll`, `/brankas`, dan `/audit-log`.
  Berkas diunduh dari `/api/export/[dataset]` dengan filter halaman aktif ikut
  terbawa. Sejak Fase 49 tombol **Ekspor** juga menyediakan Excel (.xlsx) dan
  PDF; lihat bagian 7v.
- Izin diperiksa **di server** pada setiap permintaan. Pemegang izin tinjau
  (`orders.review`, `deposits.review`, `payroll.pay`) mengekspor seluruh data;
  anggota lain hanya barisnya sendiri.
- Berkas memakai BOM UTF-8 (aman dibuka di Excel), pemisah koma, dan CRLF.
  Nilai yang diawali `=`, `+`, `@` diberi apostrof agar tidak dieksekusi sebagai
  rumus (CSV injection); angka negatif tetap terbaca sebagai angka.
- **Dashboard** kini menampilkan estimasi nilai stok, hitungan barang
  tersedia/menipis/habis, daftar **stok perlu perhatian** (di bawah ambang
  minimum atau habis), dan **transaksi terbaru**. Widget hanya muncul bila
  pengguna punya izin terkait.

## 7k. Fitur Fase 12 - Filter Riwayat & Ambang Stok

- **Filter riwayat transaksi** (`/transactions`) kini lengkap sesuai PRD §6.2:
  akun, jenis, status, **rentang tanggal** (`dari`–`sampai`), dan **pembuat**.
  Semua filter ikut terbawa ke paginasi dan ekspor CSV.
- **Rentang tanggal memakai WIB.** `created_at` disimpan sebagai `timestamptz`,
  jadi batas hari dikonversi ke `+07:00`; "11 Desember" berarti 11 Desember WIB,
  bukan UTC.
- **Filter audit log** (`/audit-log`) baru: aksi, entitas, dan rentang tanggal,
  ikut terbawa ke ekspor audit.
- **Ambang stok minimum terisi** lewat migrasi `0030`: 3 paket untuk barang
  curah Disnaker, 10 pcs untuk bahan olahan haram, dan 2 pcs untuk
  Prepare/Attachment/Alat Rampok. Sebelumnya semua `min_stock` bernilai 0
  sehingga status **Menipis** tidak pernah muncul. Angka ini titik awal dan
  bisa diubah per barang lewat Kelola Barang; paket setoran sengaja dilewati.
- **Migrasi `0031` menutup celah satuan lain.** Aturan `0030` hanya mengenal
  satuan `paket` dan `pcs`, sehingga barang yang satuannya diubah manual
  menjadi `clip` (mis. Peluru .44 Magnum) tetap tanpa ambang. `0031` memakai
  ambang per kategori tanpa melihat satuan, tetap hanya mengisi yang masih 0.

## 7l. Stok dalam Pcs (migrasi 0032–0033)

Sejak migrasi `0032`, **semua jumlah barang dihitung dalam Pcs**: stok fisik,
stok tersedia, order/withdraw, setoran, dan bahan crafting. `items.unit` tidak
lagi berarti satuan stok, melainkan **satuan harga**:

| `items.unit` | Arti |
|---|---|
| `paket` | Harga berlaku per paket (mis. Rp15.000 / 100 pcs) |
| `pcs` | Harga per pcs |
| `clip` | Harga per clip (mis. Rp70.000 / 50 pcs) |

`pack_size` (dari `pack_contents`) menentukan berapa pcs per satuan harga.
Nilai uang dihitung proporsional:

```
nilai = harga_per_satuan × jumlah_pcs / pack_size
```

Contoh: Bulu Ayam Rp15.000/paket isi 100. Setor 250 pcs → 2,5 paket →
Rp37.500. Stok 5.500 pcs → nilai stok Rp825.000.

- Input stok (restock/koreksi), order, setoran, dan crafting semuanya memakai
  Pcs. Jumlah boleh pecahan paket (50 dari 100 pcs).
- Tampilan stok selalu **Pcs**; label harga tetap **/paket** sesuai satuan.
- Migrasi `0032` mengonversi data lama: jumlah stok, order, setoran, target
  setoran, dan ambang minimum dikali isi paket; harga dan nilai uang tidak
  berubah. Konversi hanya sekali (penanda `stock_unit_pcs_v1`).
- **Bahan resep crafting tidak dikonversi.** Angkanya memang sudah ditulis
  dalam pcs (mis. 420 Kaca), jadi tetap 420 pcs setelah migrasi.
- `0033` menyesuaikan RPC `create_order`, `submit_deposit`, `submit_deposits`,
  dan `verify_deposit` agar memakai rumus proporsional di atas.

## 7m. Paket Withdraw (migrasi 0034–0035)

Selain paket setoran (`Paketan Tambang`), kini ada **paket siap ambil** yang
muncul di tab Withdraw pada `/order`:

| Paket | Isi | Harga Uang Putih |
|---|---|---|
| **PAKET PYTHON** | PYTHON 1, Peluru .44 Magnum 50, Medium Armor 2 | Rp580.000 |
| **PAKET SMG MK2** | SMG MK2 1, Peluru 9mm 150, Medium Armor 2 | Rp780.000 |
| **FULL SET** | PYTHON 1, Peluru .44 Magnum 50, Medium Armor 2, SMG MK2 1, Peluru 9mm 150 | Rp1.100.000 |

> Angka di atas mengikuti harga komponen saat dokumen ini ditulis (PYTHON
> 250.000, SMG MK2 370.000, Medium Armor 130.000, .44 Magnum 70.000/clip 50 pcs,
> 9mm 1.000/pcs). Harga paket dihitung ulang otomatis bila komponen berubah.

- **Tanpa stok sendiri.** `items.bundle_kind = 'withdraw'`. Tersedia =
  `min(floor(stok komponen / kebutuhan per paket))`, ditampilkan sebagai
  "X paket" di form withdraw dan Kelola Barang.
- **Harga = jumlah harga komponen, dihitung otomatis** (migrasi `0039`).
  Trigger pada `items` dan `item_bundle_contents` menghitung ulang harga paket
  setiap kali harga komponen atau isi paket berubah. Bila ada komponen tanpa
  harga, harga paket dikosongkan sehingga withdraw ditolak dengan pesan jelas.
  Kolom harga paket withdraw di Kelola Barang kini hanya-baca — ubah harga
  komponennya.
- **Cadangan stok ikut komponen.** Satu baris `order_items` mewakili satu
  paket (`bundle_item_id`), tetapi `reserved_stock_of` dan view stok
  menghitungnya sebagai kebutuhan komponen.
- **ACC mengurangi stok tiap komponen**, bukan paketnya. Penolakan/pembatalan
  melepas cadangan seperti biasa.
- Bahan crafting tidak bisa memakai paket (pemilih bahan menyaring
  `is_bundle`).
- `Paketan Tambang` tetap `bundle_kind = 'deposit'`: stok masuk komponen saat
  setoran diverifikasi.

## 7n. Ringkasan Anggota (`/ringkasan`)

- Halaman untuk **setiap anggota aktif**, berisi data miliknya sendiri:
  - Pendapatan belum dibayar, sudah dibayar, dan jumlah setoran menunggu.
  - **Hutang withdraw**: total nilai order `payment_status = 'hutang'` yang
    sudah disetujui/selesai. Order yang masih menunggu hanya dihitung sebagai
    "menunggu", belum masuk total.
  - **Saldo bersih** = pendapatan belum dibayar - hutang withdraw. Angka ini
    hanya informasi; potong hutang otomatis dilakukan saat Payroll (Fase 51,
    lihat bagian 7x). Hutang yang tampil adalah **sisa** setelah potongan.
  - Setoran terakhir (dengan penanda lunas/hutang), daftar withdraw hutang, dan
    riwayat pembayaran pendapatan.
- Menu **Ringkasan Saya** tampil di grup Utama untuk semua anggota.
- Bukan pengganti `/treasury`/`/transactions`; kedua halaman itu tetap khusus
  pemegang `treasury.read` dan mencatat uang tunai organisasi.

## 7o. Ringkasan Keuangan (`/ringkasan-keuangan`)

- Halaman pengelola (izin `orders.review` atau `deposits.review`; Oyabun
  otomatis) untuk melihat **semua** hutang anggota dalam satu tempat.
- Kartu ringkasan: total setoran belum dibayar, total hutang withdraw (dipisah
  Uang Putih + Uang Merah), posisi bersih (selisih keduanya, hanya informasi),
  dan jumlah withdraw hutang yang masih menunggu keputusan.
- **Rekap Hutang per Anggota** — satu baris per orang dengan tiga angka
  sekaligus: **Kantor belum bayar**, **Hutang withdraw**, dan **Selisih**
  (positif = kantor berutang, negatif = anggota berutang). Dilengkapi pencarian
  nama/username dan urutan **Nama A–Z** atau **Hutang terbesar**.
- **Setoran Belum Dibayar** - dikelompokkan per anggota, dengan jumlah setoran,
  total nilai, rincian singkat, dan tombol **Tandai lunas**
  (`settle_deposit_payment`). Setoran milik sendiri ditandai dan tombolnya mati.
- **Hutang Withdraw** - dikelompokkan per anggota, lengkap isi barang (beserta
  harga per baris) dan tombol **Tandai lunas** (`settle_order_payment`). Order
  hutang yang masih `menunggu` ikut tampil sebagai "Belum jadi hutang" tanpa
  tombol, dan nilai totalnya ditampilkan terpisah sebagai **Menunggu ACC**.
- **Hutang menghitung Uang Putih dan Uang Merah.** Sebelumnya hanya
  `total_bersih` yang dijumlahkan, sehingga order hutang yang seluruhnya Uang
  Merah tampil Rp0. Sekarang `src/lib/debt.ts` menjumlahkan sisa keduanya dan
  memisahkan totalnya per mata uang.
- **Hutang sebagian (Fase 51).** Order yang sudah dipotong sebagian tetap
  berstatus `hutang` dan tampil dengan **Sisa hutang** (total dikurangi
  `paid_bersih`/`paid_kotor`) beserta keterangan **Dipotong**. Tombol **Tandai
  lunas** melunasi sisanya dan mencatat pemasukan brankas hanya sebesar sisa
  yang belum dibayar.
- **Grafik tren 6 bulan** di atas rekap: **Arus Kas Brankas Uang** (masuk vs
  keluar, transaksi disetujui, plus selisih) untuk pemegang `treasury.read`,
  dan **Aktivitas Anggota** (jumlah setoran diverifikasi vs withdraw disetujui
  per bulan). Batang dirender di server tanpa pustaka grafik; label angka
  disembunyikan di layar sempit dan detail penuh ada di tooltip. Sejak Fase 46
  grafik yang sama juga tampil di **Dashboard** untuk pemegang izin tinjau
  (`orders.review` atau `deposits.review`), dengan tautan ke Ringkasan
  Keuangan.
- Opsi **Hutang** juga tersedia sebagai sub-tab di `/persetujuan`: pada
  Withdraw (order disetujui/selesai yang belum dibayar) dan pada Setoran
  (setoran terverifikasi yang belum dibayar).

---

## 7o. Withdraw Prepare (`/po`)

Menu tersendiri untuk mengambil perlengkapan prepare, tampil sebagai etalase
kartu:

- **Item Satuan / Paket & Bundle / Preorder Senjata** — memisahkan barang lepas,
  paket siap ambil (PAKET PYTHON, PAKET SMG MK2, FULL SET), dan preorder senjata.
- **Filter ketersediaan** — Semua Barang, Siap Ambil, Stok Habis (disembunyikan
  pada tab preorder karena semua senjata memang ditampilkan).
- **Pencarian** dan **pill kategori** dari sub-kategori barang. Urutannya
  **Senjata → Vest/Armor → Peluru → Paket → Attachment → Alat Rampok/Heist**,
  sehingga alat heist selalu di belakang.
- **Kartu barang** memuat gambar, kategori, stok, harga, rincian komponen untuk
  paket, pilihan Uang Putih/Merah bila dua harga tersedia, kolom jumlah, dan
  tombol **Tambah ke Keranjang** bergaya emas agar jelas terlihat.
- **Keranjang menempel di bawah layar** dengan jumlah barang dan total, lalu
  **Checkout Permintaan** membuka dialog berisi catatan (wajib), bukti
  screenshot opsional, dan status pembayaran Lunas/Hutang.
- Barang **Disnaker** dan **Barang Haram** tidak masuk katalog ini; keduanya
  punya tab sendiri di `/order`.
- Stok tetap diperiksa untuk withdraw biasa: jumlah melebihi stok ditolak
  sebelum dikirim.

### Preorder Senjata (migrasi `0043`)

Tab **Preorder Senjata** memuat semua senjata, termasuk yang stoknya kosong.
Bedanya dengan withdraw biasa:

- **Stok tidak dicadangkan.** Baris preorder tidak dihitung di
  `reserved_stock_of` maupun view `item_stock`, jadi barang yang sama tetap bisa
  diambil orang lain lewat withdraw biasa.
- **Stok dipotong saat ACC.** Bila stok belum cukup pada saat Waka menyetujui,
  ACC ditolak dengan pesan "Stok … belum cukup untuk preorder" sehingga stok
  tidak pernah menjadi negatif. Tambah stok lewat Restock lalu setujui lagi.
- **Penanda di database.** `orders.is_preorder` menandai order memuat
  preorder, `order_items.is_preorder` menandai barisnya.
- **Daftar PO** di `/po/daftar` menampilkan siapa memesan apa, status, catatan,
  dan nilai pesanan. Datanya dibaca dari view `preorder_overview` yang hanya
  memuat kolom aman, sehingga semua anggota aktif bisa melihat tanpa membuka
  order biasa milik orang lain.
- Paket belum bisa dipesan lewat preorder karena isinya bergantung komponen.

## 7p. Pemuatan malas & berat halaman (Fase 42)

Muatan awal JavaScript (gzip) sesudah optimasi:

| Halaman | Sebelum | Sesudah | Selisih |
|---|---|---|---|
| Dasbor (semua halaman dasbor) | ± 302,6 KB | **± 192,1 KB** | − 36% |
| Masuk / Daftar | ± 329,0 KB | **± 201,0 KB** | − 39% |

Yang dipindah ke muatan malas:

- **Supabase browser client (± 68 KB gzip)** — dulu ikut di setiap halaman
  karena `RecoveryCatcher` di root layout. Sekarang dimuat hanya saat fragmen
  pemulihan sandi ada, tombol login Discord ditekan, bukti withdraw diunggah,
  atau berkas arsip diunggah/dihapus.
- **Animasi identitas terbang (`motion`, ± 21 KB gzip)** — dulu ikut di semua
  halaman lewat `BrandFlight` di root layout. `brand-flight.tsx` kini pembungkus
  ringan yang hanya memuat `brand-flight-impl.tsx` di rute beranda dan halaman
  akses.
- **Laci navigasi ponsel & popup pengumuman** — primitif dialog Radix hanya
  dimuat saat menu ponsel pertama dibuka (dipanaskan setelah 2 detik khusus
  layar < 1024 px) atau saat memang ada pengumuman.
- **Zod (± 49 KB gzip)** — formulir akses memakai `lazyZodResolver`
  (`src/lib/lazy-zod.ts`) sehingga schema baru dimuat saat validasi pertama
  (ketika tombol kirim ditekan), bukan saat halaman dibuka.

Gambar:

| Berkas | Sebelum | Sesudah |
|---|---|---|
| `images/jigokubara-logo.webp` | 192 KB | 78,5 KB (900 px, q60) |
| `images/KOTAKITA.1.png` | 40 KB | 20 KB (WebP) |
| `app/icon.png` | 531 KB | 27 KB (192 px, palet) |
| `app/apple-icon.png` | 75 KB | 24 KB |
| `icons/icon-512.png` | 664 KB | 166 KB |
| `icons/icon-192.png` | 104 KB | 32 KB |

## 7q. Backup database terjadwal & tautan reset sandi (Fase 43)

**Backup otomatis** — `.github/workflows/backup.yml` berjalan harian pukul
00:00 WIB (dan bisa dipicu manual dari tab **Actions → Backup Database → Run
workflow**). Isi rahasia berikut di GitHub → **Settings → Secrets and variables
→ Actions**:

| Secret | Isi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL proyek Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key (rahasia) |
| `BACKUP_PASSPHRASE` | Frasa sandi bebas untuk enkripsi — simpan baik-baik; tanpa ini backup tidak bisa dibuka |

Karena repo ini publik, backup **tidak pernah diunggah mentah**. Workflow
mengemas `backups/` menjadi `backup.tar.gz.enc` (AES-256, PBKDF2 200.000
iterasi) dan menyimpannya sebagai artifact `backup-<run_id>` selama 30 hari.
Untuk membuka di komputer sendiri (Git Bash/WSL/Linux):

```bash
export BACKUP_PASSPHRASE='frasa sandi yang sama'
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -pass env:BACKUP_PASSPHRASE -in backup.tar.gz.enc -out backup.tar.gz
tar -xzf backup.tar.gz
```

**Tautan reset sandi oleh Oyabun** — di `/organization` → **Aksi (⋯)** →
**Tautan reset sandi** (hanya anggota aktif, bukan akun sendiri). Aplikasi
membuat tautan pemulihan sekali pakai lewat Supabase Auth (`generateLink`
recovery, berlaku ±1 jam) lalu menampilkannya untuk disalin dan dikirim manual
ke anggota (Discord/WhatsApp). Tautan/token tidak disimpan di database;
pembuatannya dicatat di audit log (`member.reset_link`). Fitur ini berguna
karena email bawaan Supabase sering dibatasi sehingga tidak sampai ke anggota.

## 7r. Rekap Discord otomatis (Fase 44)

Workflow `.github/workflows/discord-recap.yml` diperiksa setiap hari pukul
00:00 WIB (17:00 UTC) dan hanya mengirim:

- **Rekap mingguan** setiap hari Senin untuk 7 hari penuh sebelumnya
  (Senin–Minggu),
- **Rekap bulanan** setiap tanggal 1 untuk bulan kalender sebelumnya.

Isi rekap: anggota baru aktif, withdraw disetujui/selesai, setoran diverifikasi
beserta nominalnya, crafting disetujui, transaksi bisnis disetujui, pendapatan
dibayar beserta totalnya, dan saldo brankas (Uang Putih & Uang Merah). Rekap
tidak me-mention role. Tautan mengarah ke `/dashboard`, footer
"Jigokubara-Gumi · Rekap"; semua periode mengikuti WIB.

Secret GitHub yang dipakai: `NEXT_PUBLIC_SUPABASE_URL` dan
`SUPABASE_SERVICE_ROLE_KEY` (sudah diisi untuk backup) serta
`DISCORD_WEBHOOK_URL` (tambahkan di **Settings → Secrets and variables →
Actions**). Opsional: `DISCORD_RECAP_WEBHOOK_URL` bila rekap ingin dikirim ke
channel Discord yang berbeda dari notifikasi lain.

Uji manual: **Actions → Rekap Discord → Run workflow**, pilih `mingguan`,
`bulanan`, atau `otomatis`. Di komputer sendiri:

```bash
npm run recap -- --mingguan --kering  # tampilkan payload tanpa mengirim
npm run recap -- --bulanan            # kirim; butuh DISCORD_WEBHOOK_URL di .env.local
```

`--akhir=YYYY-MM-DD` dipakai untuk menguji periode tertentu. Pelunasan hutang
withdraw (`settleOrderPaymentAction`) juga mengirim embed "Pelunasan Withdraw"
ke webhook yang sama.

## 7s. Verifikasi dua langkah (2FA) Oyabun (Fase 45)

Khusus akun **Oyabun** (anggota lain tidak melihat kartunya). Memakai MFA TOTP
bawaan Supabase Auth — tidak perlu migrasi database.

- **Mengaktifkan:** `/profil` → **Verifikasi dua langkah (2FA)** → **Aktifkan
  2FA** → pindai kode QR dengan Google Authenticator/Authy (atau salin kunci
  rahasia) → masukkan 6 digit kode → **Verifikasi & aktifkan**. Setelah aktif,
  kode 6 digit diminta setiap kali masuk (halaman `/verifikasi-2fa`).
- **Menonaktifkan:** `/profil` → **Nonaktifkan 2FA** → masukkan kode 6 digit
  yang valid.
- **Proteksi:** semua halaman internal, server action, ekspor CSV, dan
  `getCurrentUserWithPermissions` menolak sesi `aal1` selama akun punya faktor
  TOTP terverifikasi. Setelah login password, sesi harus dinaikkan ke `aal2`
  lewat kode 6 digit. Mention/percobaan kode dibatasi 6 kali per 5–10 menit.
- **Audit:** aktivasi dan penonaktifan dicatat sebagai `member.mfa_enabled` dan
  `member.mfa_disabled` (tanpa rahasia/QR).
- **Kehilangan ponsel autentikator:** jalankan dari komputer yang memiliki
  `.env.local`:

  ```bash
  npm run mfa:reset -- email-oyabun@contoh.com --ya
  ```

  Perintah ini menghapus semua faktor TOTP akun lewat Supabase Admin API dan
  mengeluarkan seluruh sesinya. Setelah itu masuk dengan kata sandi lalu
  daftarkan ulang 2FA di Profil Saya.

## 7t. Pencarian global Ctrl+K (Fase 47)

Pencarian cepat ke seluruh aplikasi tanpa meninggalkan halaman. Tidak perlu
migrasi database.

- **Membuka:** tekan `Ctrl+K` (Windows/Linux) atau `Cmd+K` (macOS), klik tombol
  **Cari…** di bawah logo sidebar, atau ikon kaca pembesar di header ponsel.
- **Mencari:** ketik minimal 2 karakter. Hasil dikelompokkan menjadi
  **Halaman** (menu yang boleh diakses + Profil Saya, tampil paling atas),
  **Anggota** (hanya pemegang `members.manage`/Oyabun), **Barang** (katalog
  aktif non-paket → `/brankas?q=…`), **Pengumuman** (`/announcements?q=…`), dan
  **Arsip** (hanya pemegang `archives.manage`/Oyabun → `/archives?q=…`).
- **Navigasi:** `↑`/`↓` memilih baris, `Enter` membuka, `Esc` menutup. Saat
  kotak masih kosong, dialog menampilkan saran halaman yang bisa diakses.
- **Server:** `globalSearchAction` memeriksa sesi aktif dan `aal2`, membatasi
  120 pencarian/menit per pengguna, membersihkan karakter liar dari kata kunci,
  dan mengabaikan kelompok yang gagal tanpa menggagalkan kelompok lain.

## 7u. Animasi ringan (Fase 48)

Gerak halus di panel internal yang seluruhnya memakai CSS (tanpa pustaka atau
JavaScript tambahan) dan hanya menganimasikan `opacity`/`transform` agar
dikerjakan compositor tanpa memicu layout ulang.

- **Pindah halaman:** konten utama masuk dengan pudar + geser 8px (280 ms)
  setiap rute berganti; query string (tab/filter) tidak memicu ulang.
- **Muncul bergiliran:** kartu dan bagian Dashboard, statistik Brankas/Setoran
  Wajib/Ringkasan Keuangan, serta daftar barang/pengumuman/arsip yang sudah ada
  memakai `.stagger-item` dengan jeda dibatasi maksimal 10 item (300 ms) agar
  daftar panjang tidak terasa lambat.
- **Grafik & progres:** batang grafik tumbuh dari dasar (30–255 ms berurutan)
  dan isi bilah progres berjalan dari kiri saat pertama tampil.
- **Interaksi:** kartu terangkat 2px saat di-hover (hanya perangkat berpenunjuk
  presisi), garis aktif sidebar tumbuh, ikon menu membesar halus, lencana angka
  muncul sekali dengan sedikit pantulan, dan titik status "Menunggu" berdenyut
  pelan.
- **Pemuatan:** kerangka (skeleton) memakai kilau tipis menggantikan kedipan.
- **Hemat gerak:** `prefers-reduced-motion: reduce` mematikan seluruh animasi
  di atas, mematikan efek angkat hover, dan mengembalikan gulir ke instan.

## 7v. Ekspor CSV, Excel, dan PDF (Fase 49)

Tombol **Ekspor** di halaman data kini membuka pilihan **CSV**, **Excel
(.xlsx)**, dan **PDF (.pdf)**. Tidak perlu migrasi database.

- **Cakupan:** dataset tetap sama (`transaksi`, `withdraw`, `setoran`,
  `payroll`, `stok`, `audit`) dan filter halaman aktif ikut terbawa ke ketiga
  format.
- **Alamat:** `/api/export/[dataset]` untuk CSV (default), `?format=xlsx` untuk
  Excel, dan `?format=pdf` untuk PDF. Format lain ditolak dengan `400`.
- **Excel:** berkas `.xlsx` asli berisi satu lembar, baris header dibekukan,
  filter otomatis aktif, dan angka disimpan sebagai sel angka asli. Teks selalu
  ditulis sebagai `inlineStr` sehingga nilai seperti `=1+1` tidak pernah
  dieksekusi sebagai rumus. Pembentuknya ditulis sendiri di `src/lib/xlsx.ts`
  (ZIP + SpreadsheetML) tanpa pustaka tambahan.
- **PDF:** A4 lanskap dengan header tabel berulang, nomor halaman, dan angka
  berformat ribuan Indonesia. Teks panjang dipotong maksimal 3 baris per sel;
  PDF dibatasi 2.000 baris pertama dengan catatan di bawah judul, sedangkan
  Excel/CSV tetap memuat seluruh data (hingga batas ekspor 20.000 baris).
  Pustaka `pdf-lib` hanya dipakai di server dan tidak masuk bundle klien.
- **CSV:** tetap angka mentah, BOM UTF-8, pemisah koma, CRLF, dan proteksi
  injeksi rumus.
- **Izin:** pemeriksaan tetap di server per dataset; tanpa sesi `401`, tanpa izin
  `403`, format tidak dikenal `400`.

## 7w. E2E Playwright di CI (Fase 50)

Pengujian browser end-to-end memakai **Playwright** (Chromium) terhadap build
produksi. Tidak ada database live yang disentuh: server Supabase tiruan statis
(`e2e/mock-supabase.mjs`) melayani login/logout dan profil satu akun Waka uji,
tanpa operasi tulis.

- **Cakupan 12 uji:**
  - `e2e/smoke.spec.ts` (10 uji, aman tanpa database): beranda publik, validasi
    formulir login/daftar/lupa sandi, tombol tampilkan sandi, pesan dari query
    string login, halaman akses ditolak, pengalihan rute internal ke
    `/login?next=...`, penolakan `401` untuk semua dataset ekspor dalam format
    CSV/Excel/PDF tanpa sesi, aset PWA/ikon/logo/panduan, serta lebar halaman
    ponsel tanpa gulir horizontal.
  - `e2e/auth.spec.ts` (2 uji, aktif bila `E2E_MOCK_SUPABASE=1`): sandi salah
    ditolak, sandi benar masuk mengikuti `next=/profil`, data profil Waka
    tampil, tombol **Keluar** menghapus sesi; dialog **Bayar** di `/payroll`
    menampilkan potongan hutang, **Dibayar bersih**, sisa hutang, dan centang
    potong yang bisa dilepas.
- **Konfigurasi:** `playwright.config.ts` menjalankan server tiruan di
  `127.0.0.1:54321` dan aplikasi di `127.0.0.1:3000`; mode hemat gerak aktif
  agar animasi tidak membuat uji goyah; trace dan tangkapan layar disimpan saat
  gagal.
- **CI:** `.github/workflows/ci.yml` membangun aplikasi dengan URL Supabase
  tiruan, memasang Chromium (`npx playwright install --with-deps chromium`),
  menjalankan `npm run test:e2e`, dan mengunggah laporan Playwright bila gagal.
- **Lokal:** jalankan `npm run build` lalu `npm run test:e2e`. Tanpa
  `E2E_MOCK_SUPABASE=1`, 10 uji smoke berjalan dan uji login dilewati. Untuk
  menjalankan uji login secara lokal, build dengan
  `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` lalu jalankan dengan
  `E2E_MOCK_SUPABASE=1`.
- **Dependensi:** hanya `@playwright/test` (versi tepat `1.65.2`, devDependency)
  dan Chromium; tidak ada migrasi atau secret baru.

## 7x. Potong hutang otomatis di Payroll (Fase 51, migrasi 0055)

Saat Waka/Oyabun membayar pendapatan anggota di `/payroll`, hutang withdraw
anggota tersebut dipotong otomatis dari pendapatan dengan **mata uang yang
sama**. Tidak ada uang tunai yang berpindah untuk bagian yang dipotong.

- **Aturan potongan:**
  - Hutang Uang Putih (`total_bersih - paid_bersih`) hanya dipotong dari
    pendapatan Uang Putih; hutang Uang Merah (`total_kotor - paid_kotor`)
    hanya dari pendapatan Uang Merah.
  - Order terlama dilunasi lebih dulu (`created_at`, lalu `id`).
  - Potongan boleh sebagian. Selama sisa putih atau merah masih ada, order
    tetap `hutang`; setelah keduanya nol, order otomatis menjadi `lunas`.
  - Bila pendapatan lebih kecil dari sisa hutang, seluruh pendapatan terpotong
    dan sisa hutang tetap tercatat. Bila pendapatan lebih besar, hutang lunas
    dan sisanya dibayar tunai.
  - Potongan aktif secara bawaan; dialog **Bayar** menampilkan rincian lengkap
    dan menyediakan centang **Potong hutang withdraw** untuk melewatinya.
- **Pencatatan:**
  - `payrolls.total_amount` tetap nilai **bruto** pendapatan (jumlah setoran
    yang dibayar). Potongan disimpan di `debt_offset_putih`, `debt_offset_kotor`,
    dan rincian order di `debt_orders`; uang tunai yang dibayarkan adalah
    **dibayar bersih** = bruto - potongan.
  - Brankas mencatat pengeluaran bruto untuk setoran (trigger `0051`) dan
    pemasukan pelunasan hutang secara bertahap (trigger order income yang
    sekarang mengikuti selisih `paid_*`). Dampak bersihnya sama dengan uang
    tunai yang benar-benar dibayarkan.
  - Pelunasan manual (**Tandai lunas**) melunasi sisa order dan mencatat
    pemasukan hanya sebesar sisa yang belum dibayar.
  - Audit log `payroll.pay` memuat `debt_offset_putih`, `debt_offset_kotor`,
    `debt_orders`, dan `net_amount`.
- **Tampilan:** `/payroll` menampilkan hutang dan perkiraan potongan per
  anggota; riwayat pembayaran dan `/ringkasan` menampilkan bruto, potongan,
  dan dibayar bersih. `/ringkasan-keuangan`, `/persetujuan?tab=withdraw&sub=hutang`,
  dan riwayat `/order` menampilkan **sisa hutang** untuk order yang sudah
  dipotong sebagian.
- **Ekspor:** kolom payroll ditambah **Total pendapatan**, **Potongan hutang
  putih**, **Potongan hutang merah**, dan **Dibayar bersih**; ekspor withdraw
  ditambah **Dibayar/Sisa Hutang Putih & Merah**. Angka tetap mentah.
- **Kompatibilitas:** kode membaca kolom baru dengan fallback ke skema lama,
  dan `pay_payroll` lama tetap dipakai bila pengguna tidak meminta potongan.
  Setelah migrasi `0055` dijalankan, fitur potong hutang aktif penuh.
- **Uji:** `npm run test:offset` (37 pemeriksaan database) menguji potongan
  sebagian, urutan order, pemisahan mata uang, opsi lepas potongan, saldo
  brankas bruto/bersih, audit log, dan pelunasan manual sisa. `npm run test:debt`
  menguji perhitungan sisa hutang dan offset (16 pemeriksaan).

## 7y. Polish tampilan "Elegan Gelap Emas" (Fase 52)

Polish visual ringan tanpa migrasi, dependensi baru, atau perubahan logika
bisnis. Semua dekorasi memakai CSS statis (gradient, border, bayangan) tanpa
`blur` tambahan maupun JavaScript baru, dan tetap menghormati
`prefers-reduced-motion`.

- **Kartu & panel:** `.surface-panel` mendapat kilau emas halus di kiri atas
  dan garis highlight di dalam; kelas baru `.stat-panel` memberi garis emas
  tipis di atas kartu dan kilau lembut di kanan atas. Dipakai di kartu
  statistik `/brankas`, `/deposits`, `/payroll`, `/ringkasan`, dan
  `/ringkasan-keuangan`. Ikon kartu `/brankas` kini di dalam medali emas.
- **Header halaman:** `PageHeader` mendapat watermark asanoha tipis di kanan
  atas (hanya desktop), garis emas pendek di bawah header, dan garis aksen
  sebelum eyebrow.
- **Tabel:** kelas `.table-shell` membungkus `Table` dan tabel transaksi
  manual: panel kaca gelap, border emas tipis, latar header gelap, dan hover
  baris emas lembut. `TableRow` memakai hover emas.
- **Badge & tombol:** `StatusBadge` diberi highlight dalam dan titik status
  bercahaya; tombol utama mendapat highlight dalam dan bayangan lembut.
  Warna utama tetap `bg-primary` sehingga tombol emas yang menimpa `bg-gold`
  tidak berubah.
- **Empty state:** medali ikon lebih besar dengan cincin dalam, gradasi emas,
  dan pendar radial tipis.
- **Radius:** `--radius` naik dari `0.375rem` ke `0.5rem` agar sudut kartu
  dan tombol lebih lembut.
- **Berkas:** `src/app/globals.css`, `src/components/layout/page-header.tsx`,
  `src/components/ui/{table,empty-state,status-badge,button}.tsx`, halaman
  statistik terkait, dan tabel transaksi.
- **Uji:** typecheck, lint, seluruh `npm test`, build, dan 12 E2E Playwright
  tetap lulus; tidak ada perubahan skema. Sidebar dan halaman login kemudian
  dilanjutkan pada Fase 53 (bagian 7z).

## 7z. Polish sidebar & halaman akses (Fase 53)

Lanjutan Paket 2 "Elegan Gelap Emas" untuk navigasi utama dan halaman
masuk/daftar/pemulihan. Tetap CSS statis tanpa dependensi baru, tanpa migrasi,
tanpa perubahan logika, dan tanpa `blur` tambahan.

- **Permukaan sidebar:** kelas `.sidebar-surface` memberi pendar emas halus di
  puncak, watermark asanoha sangat tipis (ditimpa lapisan gelap 64% agar tidak
  mengganggu teks), dan gradasi gelap. Dipakai sidebar desktop dan laci
  navigasi ponsel (`mobile-nav.tsx`). Sidebar desktop kini opak sehingga
  `backdrop-blur` lama dilepas — lebih ringan untuk GPU.
- **Header sidebar:** garis emas tipis di bawah logo (desktop dan ponsel).
- **Grup & item navigasi:** label grup diawali garis emas pendek; ikon setiap
  item berada dalam kotak kecil `size-6`; item aktif memakai gradasi emas
  transparan, border emas tipis, highlight dalam, dan garis emas vertikal di
  kiri dengan pendar lembut. Item nonaktif menyalakan kotak ikon saat hover.
- **Pencarian & kartu akun:** kolom cari ber-border emas tipis dengan highlight
  dalam; kartu profil di kaki sidebar ber-border emas dan gradasi emas/ungu.
- **Kartu halaman akses:** `AuthFormFrame` mendapat kelas `auth-frame`; CSS
  menambahkan sudut emas 52px di kiri atas dan kanan bawah setiap kartu form
  (masuk, daftar, lupa sandi, atur sandi, verifikasi 2FA, gerbang pemulihan)
  serta garis emas pendek sebelum label eyebrow di header kartu. Ukuran kartu
  tidak berubah sehingga animasi `AuthFormFrame` tetap akurat.
- **Latar kolom form:** pendar emas radial tipis di belakang kartu (desktop).
- **Berkas:** `src/app/globals.css`, `src/components/layout/dashboard-shell.tsx`,
  `src/components/layout/mobile-nav.tsx`, `src/components/auth/auth-form-frame.tsx`,
  `src/app/(auth)/layout.tsx`.
- **Uji:** typecheck, lint, `npm test`, build, dan 12 E2E Playwright lulus
  (termasuk uji lebar ponsel halaman publik). Tidak ada perubahan skema.

## 7aa. Penyelarasan landing & hero Dashboard (Fase 54)

Penutup Paket 2: landing page dan kartu hero Dashboard diselaraskan dengan
ornamen emas yang sama. Tetap CSS statis tanpa dependensi baru, tanpa migrasi,
tanpa perubahan logika, dan justru mengurangi beban `blur`.

- **Landing (`/`):**
  - Tombol **Masuk** memakai bayangan emas, highlight dalam, dan `hover-lift`;
    **Daftar anggota** berborder emas tipis dengan latar transparan yang
    menyala saat hover; keduanya `rounded-lg` seperti tombol utama aplikasi.
  - Kolom teks hero di desktop mendapat kurung sudut emas tipis (kiri atas dan
    kanan bawah) yang seirama dengan lambang dan kartu halaman akses;
    tersembunyi di ponsel. Offset negatif dipakai agar teks dan titik
    penerbangan lambang tidak bergeser.
- **Hero Dashboard (`/dashboard`):**
  - Dua bola `blur-3xl` dekoratif diganti dua lapisan radial-gradient statis
    (tanpa filter blur, lebih ringan); ditambah `stat-panel` (garis emas atas)
    dan kurung sudut emas kiri atas/kanan bawah.
  - Avatar diberi cincin emas tipis; baris statistik (anggota aktif, pendaftaran
    menunggu, status akun) dipisah garis vertikal emas halus di desktop.
  - Kartu **Uang Putih** dan **Uang Merah** memakai `stat-panel` sehingga
    mendapat garis emas tipis di atas.
- **Berkas:** `src/app/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx`.
- **Uji:** typecheck, lint, `npm test`, build, dan 12 E2E Playwright lulus
  (termasuk uji lebar ponsel landing). Tidak ada perubahan skema.

## 7ab. Rapikan tema emas — kurangi efek dekoratif (Fase 55)

Penyederhanaan tampilan "Elegan Gelap Emas" agar lebih tenang: pendar,
gradien bertumpuk, ornamen dekoratif, dan animasi dekoratif dilepas; identitas
emas (Cinzel, wordmark, logo, bingkai tipis, latar gelap plum) dipertahankan.
Tanpa dependensi baru, tanpa migrasi, tanpa perubahan logika.

- **Latar & permukaan (`globals.css`):** latar halaman hanya `--background`
  dengan tekstur seigaiha tipis (tanpa radial ungu/emas dan `background-attachment: fixed`).
  `.surface-panel` jadi bidang datar `--card` berborder emas tipis; `.stat-panel`
  dan gradien `.table-shell` dihapus; `.sidebar-surface` datar `--sidebar` tanpa
  pendar/watermark asanoha; dekorasi `.auth-frame` dan `.asanoha-overlay` dihapus.
- **Animasi:** keyframes dekoratif (`fade-up`, `drift`, `float-y`, `turn`,
  `ember`, `scan`, `draw-x`, `stagger-in`, `page-in`, `bar-rise`, `badge-pop`)
  beserta kelasnya dihapus, termasuk `.hover-lift` dan `src/lib/stagger.ts`.
  Yang tersisa hanya umpan balik fungsional: `.progress-fill`,
  `.skeleton-shimmer`, `.soft-pulse`, dan transisi identitas terbang
  (`BrandFlight`, tanpa kurung sudut di lambang).
- **Landing (`/`) & halaman akses:** blob blur, partikel api, pendar conic
  berputar, garis scan, kurung sudut, bayangan glow tombol, dan animasi masuk
  dilepas. Panel akses tanpa blob/asanoha/pendar radial; kartu form polos
  berbingkai tipis. `BrandFlight` tetap berjalan (titik `data-flight` sama).
- **Sidebar & Dashboard:** menu aktif datar `bg-sidebar-accent` + garis emas
  kiri tanpa pendar; ikon tidak membesar saat hover; kartu profil, kolom cari,
  dan topbar ponsel tanpa gradien/blur. Hero Dashboard tanpa asanoha, radial
  gradient, kurung sudut, dan glow avatar; kartu Uang Putih/Merah serta halaman
  Brankas Uang tanpa lapisan gradien warna; daftar kartu tidak lagi beranimasi
  bergilir atau terangkat saat hover.
- **Komponen:** `GoldDivider` jadi garis tipis polos; `EmptyState` tanpa
  asanoha/pendar/cincin ganda; `PageHeader` tanpa asanoha; `KotakitaLogo`
  tanpa drop-shadow emas; `ItemThumb` latar datar; tombol default, badge
  status, dan grafik batang tanpa bayangan/animasi; form crafting dan
  deposit/withdraw tanpa shadow glow; katalog Prepare tanpa backdrop-blur dan
  kartu terpilih memakai latar solid `bg-secondary`.
- **Berkas:** `src/app/globals.css`, `src/app/page.tsx`,
  `src/app/(auth)/layout.tsx`, `src/app/(dashboard)/dashboard/page.tsx`,
  `src/app/(dashboard)/treasury/page.tsx`, `src/components/layout/*`,
  `src/components/orders/*`, `src/components/ui/*`, serta halaman daftar yang
  sebelumnya memakai animasi bergilir (`announcements`, `archives`, `brankas`,
  `deposits`, `kelola`, `payroll`, `ringkasan`, `ringkasan-keuangan`).
  `src/lib/stagger.ts` dihapus.
- **Uji:** typecheck, lint, `npm test`, build, dan 12 E2E Playwright lulus
  (termasuk uji lebar ponsel halaman publik). Tidak ada perubahan skema.

## 8. Database

### Tabel

- `ranks` — Oyabun, Waka, Aniki (`is_system`)
- `permissions` — 15 kode izin
- `rank_permissions` — pemetaan jabatan ↔ izin
- `profiles` — profil anggota (`id = auth.users.id`)
- `activity_logs` — audit insert-only
- `organization_settings` — key-value JSONB, termasuk `org_name`
- `categories` — kategori brankas (Disnaker, Barang Haram, Prepare, Attachment, Alat Rampok/Heist)
- `items` — barang, harga jual/setor, satuan, ambang stok, status aktif
- `stock_movements` — riwayat stok insert-only (`restock`, `order`, `setoran`, `koreksi`)
- `orders` — order anggota (`menunggu`, `disetujui`, `ditolak`, `selesai`, `dibatalkan`)
- `order_items` — rincian barang per order dengan snapshot nama, satuan, harga
- `treasury_accounts` — dua akun saldo: `putih` dan `merah`
- `treasury_transactions` — buku besar pemasukan, pengeluaran, setoran, penarikan
- `deposit_rules` — barang wajib setor, target, dan periode
- `deposits` — laporan setoran anggota dengan snapshot harga setor
- `payrolls` — pembayaran pendapatan anggota
- `announcements` — pengumuman internal (`is_pinned`, `published_at`, penulis)
- `archive_documents` — metadata dokumen arsip; berkas di bucket privat `arsip`
- `crafting_recipes`, `crafting_recipe_ingredients` — resep dan bahan (migrasi `0026`)
- `crafting_requests`, `crafting_request_items` — permintaan crafting anggota
- `item_bundle_contents` — komposisi paket setoran (Paketan Tambang → Emas/Besi/Tembaga)

View `active_member_directory` menyediakan daftar anggota aktif **tanpa kolom
sensitif** (`rejection_reason`, `approved_by`, `approved_at`).

View `item_stock` menghitung `physical_stock`, `reserved_stock`,
`available_stock`, `stock_status`, `stock_value`, dan `is_bundle` dari riwayat
stok. `reserved_stock` berasal dari `order_items` pada order `menunggu` **dan**
`crafting_request_items` pada permintaan crafting `menunggu`.

View `treasury_overview` menghitung `balance`, `total_masuk`, `total_keluar`,
dan `pending_count` per akun. Saldo **tidak** disimpan di kolom; selalu dihitung
dari transaksi berstatus `disetujui`.

View `earnings_overview` merangkum pendapatan per anggota. View berjalan sebagai
owner dan membatasi baris: pemegang `payroll.pay` melihat semua anggota, anggota
lain hanya barisnya sendiri.

### Fungsi helper

`is_active_member()`, `is_oyabun()`, `has_permission(code)` — semuanya
`SECURITY DEFINER` dengan `search_path` terkunci.

### RPC atomik

`approve_member`, `reject_member`, `change_member_rank`, `set_member_status`,
`save_category`, `save_item`, `record_stock_movement`, `create_order`,
`decide_order`, `complete_order`, `cancel_order`, `record_treasury_transaction`,
`request_withdrawal`, `decide_withdrawal`, `cancel_withdrawal`,
`save_deposit_rule`, `delete_deposit_rule`, `submit_deposit`, `verify_deposit`,
`pay_payroll`. Setiap RPC memeriksa izin, mengunci baris target bila perlu, dan
menulis `activity_logs` dalam transaksi yang sama.

RPC crafting (migrasi `0026`): `save_crafting_recipe`, `submit_crafting`,
`decide_crafting`, `cancel_crafting`.

### Proteksi

- RLS aktif di semua tabel.
- Pengguna hanya dapat mengubah kolom non-sensitif miliknya; trigger menolak
  perubahan `status`/`rank_id`/kolom persetujuan.
- `activity_logs` tidak dapat di-UPDATE/DELETE/TRUNCATE, bahkan oleh service
  role (trigger).
- `stock_movements` juga insert-only; trigger menolak UPDATE/DELETE/TRUNCATE.
- Trigger `guard_stock_not_negative` mengunci baris barang dan menolak pergerakan
  yang membuat stok negatif **atau** turun di bawah stok yang dicadangkan.
- Tabel `categories`, `items`, `stock_movements`, `orders`, `order_items`,
  `treasury_accounts`, `treasury_transactions`, `deposit_rules`, `deposits`, dan
  `payrolls` tidak memberi grant tulis kepada `authenticated`; semua penulisan
  lewat RPC.
- Order hanya terlihat oleh pemiliknya, kecuali pemegang `orders.review`.
- Waka/Oyabun tidak dapat meng-ACC order miliknya sendiri (dicek di RPC).
- Transaksi keuangan tidak dapat diubah atau dihapus; trigger menolak UPDATE
  pada kolom inti dan seluruh DELETE/TRUNCATE.
- Hanya Oyabun yang dapat menyetujui/menolak penarikan (dicek di RPC).
- Saldo hanya berubah dari transaksi `disetujui`, dan pengeluaran melebihi saldo
  ditolak dengan pesan yang jelas.
- Setoran dan payroll tidak dapat diubah atau dihapus; trigger menolak UPDATE
  kolom inti dan seluruh DELETE/TRUNCATE.
- Verifikator tidak dapat memverifikasi setoran miliknya sendiri.
- Pemegang `payroll.pay` tidak dapat membayar pendapatannya sendiri.
- Service role hanya diimpor dari kode server (`import "server-only"`).

---

## 9. Perintah

```bash
npm run dev        # pengembangan
npm run lint       # ESLint
npm run typecheck  # tsc --noEmit
npm run build      # build produksi
npm run test:db    # uji migrasi/RLS/RPC/trigger/bootstrap via PGlite
npm run test:csv   # uji pembentuk CSV (escaping, BOM, anti-formula)
npm run test:dates # uji helper tanggal (validasi & batas hari WIB)
npm run test:stock # uji stok pcs & nilai uang proporsional
npm run test:pcs   # uji konversi data lama (paket) ke pcs
npm run test:ammo  # uji ikon amunisi (0036)
npm run test:redirect # uji validasi tujuan setelah masuk
npm run test:preorder # uji preorder senjata (0043)
npm run test:income   # uji pemasukan withdraw otomatis (0046)
npm run test:debt     # uji perhitungan hutang putih + merah
npm run test:trend    # uji helper tren bulanan (zona WIB)
npm run test:discord  # uji pembentuk pesan webhook Discord
npm run test:mfa      # uji bantuan 2FA (level aal, tujuan aman)
npm run test:search   # uji bantuan pencarian global (normalisasi, tautan)
npm run test:export   # uji pembentuk ekspor CSV, Excel (.xlsx), dan PDF
npm run test:offset   # uji potong hutang otomatis di payroll (0055)
npm run test:e2e      # E2E Playwright (butuh build; CI memakai Supabase tiruan)
npm run test       # semua uji di atas + test:db
npm run check:migrations  # cek migrasi mana yang belum dijalankan di Supabase live
npm run backup     # backup seluruh tabel ke backups/<waktu>/ (JSON + CSV)
npm run recap -- --mingguan --kering  # pratinjau rekap Discord tanpa mengirim
npm run mfa:reset -- email@contoh.com --ya  # darurat: hapus faktor 2FA akun
npm run check:supabase  # cek koneksi, tabel, seed, RPC ke proyek Supabase nyata
npm run check:security  # uji RLS/RPC memakai akun uji (butuh akun di docs/TEST_ACCOUNTS.md)
node scripts/build-apply-all.mjs  # gabungkan ulang supabase/apply_all.sql
```

Hasil verifikasi terakhir: **lint, typecheck, build lulus**, **315 pemeriksaan
database offline + 9 CSV + 7 tanggal + 13 stok + 7 konversi pcs + 4 ikon amunisi
+ 8 pengalihan + 27 Discord + 4 2FA + 4 pencarian + 9 ekspor + 16 hutang
+ 37 potong hutang payroll + 12 E2E Playwright (10 smoke + 2 login/profil/payroll
dengan Supabase tiruan) lulus**, serta
**`check:supabase` dan `check:security` (48 pemeriksaan) lulus terhadap proyek
Supabase nyata** (lihat `docs/TESTING.md`).

### Kinerja

Fungsi Vercel dijalankan di region **`hnd1` (Tokyo)** lewat `vercel.json`,
sama dengan region proyek Supabase (`ap-northeast-1`). Hasil pengukuran:

| Kondisi | Waktu server per halaman |
|---|---|
| Sebelum optimasi (region `iad1`, US East) | 3.400–6.300 ms |
| Region `sin1` (Singapore) — salah tebak | 1.000–1.400 ms |
| **Region `hnd1` (Tokyo) + query paralel + izin digabung** | **354–514 ms** (rata-rata 425 ms) |

Biaya satu perjalanan ke database, diukur dari dalam fungsi:

| Region fungsi | Satu query | 5 query paralel |
|---|---|---|
| `sin1` | 91–156 ms | 131–293 ms |
| **`hnd1`** | **21–37 ms** | **50–80 ms** |

Yang diubah:

- **Region fungsi disamakan dengan region database.** Sebelumnya `iad1`
  (US East) sementara Supabase di Tokyo; setiap kueri menyeberang Pasifik.
  Cek region Supabase di Project Settings → General → Region, lalu set kode
  Vercel yang setara (`ap-northeast-1` → `hnd1`).
- **Widget dashboard dimuat serentak.** Sebelumnya delapan kelompok query
  berjalan berurutan.
- **Profil, jabatan, dan izin dibaca dalam satu kueri** bertingkat
  (`profiles → ranks → rank_permissions → permissions`). Sebelumnya dua
  kueri, tiga untuk Oyabun.
- **Proxy tidak lagi membaca tabel `profiles` pada halaman internal.**
  Status anggota sudah diperiksa `requireActiveMember()` di layout; proxy
  hanya memeriksanya di halaman masuk/daftar/beranda.

> Catatan: `vercel --prod` mengunggah folder kerja, bukan riwayat Git. Bila
> ingin deploy dari commit tertentu, push dulu lalu hubungkan repo di
> dashboard Vercel agar setiap push memicu deploy otomatis.

---

## 10. Deploy ke Vercel

**Status: sudah terpasang.** Proyek Vercel `jigokubara-gumi` (akun
`pebry-andrian`) aktif di **https://jigokubara-gumi.vercel.app**.

Langkah yang sudah dilakukan:

1. `vercel link --project jigokubara-gumi`.
2. Environment variables terpasang untuk production, preview, dan development:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_SITE_URL=https://jigokubara-gumi.vercel.app`
   - `SUPABASE_SERVICE_ROLE_KEY` (disimpan sebagai *sensitive*)
   - `DISCORD_WEBHOOK_URL` + opsional `DISCORD_MENTION_ROLE_ID` — tambahkan
     sendiri di Vercel → Settings → Environment Variables (Production) untuk
     mengaktifkan notifikasi Discord (antrean baru, keputusan, pengumuman,
     pendaftar, pendapatan, pelunasan). Rekap berkala memakai
     `.github/workflows/discord-recap.yml` (lihat bagian 7r).
3. `vercel --prod` → build lulus, domain produksi aktif.

Langkah manual yang masih harus dilakukan di dashboard:

1. **Supabase → Authentication → URL Configuration**: isi Site URL
   `https://jigokubara-gumi.vercel.app` (sudah dilakukan) dan tambahkan
   Redirect URLs `https://jigokubara-gumi.vercel.app/**` serta
   `http://localhost:3000/**`. Tanpa daftar Redirect URLs, Supabase
   **mengabaikan** `redirectTo` dan selalu kembali ke Site URL; alur pemulihan
   sandi tetap berjalan berkat `RecoveryCatcher`, tetapi pengguna tidak
   mendarat langsung di halaman tujuan.
2. **Hubungkan repo GitHub** di Vercel (Settings → Git) agar setiap push ke
   `main` otomatis deploy. **Sudah tersambung** (repo
   `pebryandrian/Jigokubara-Gumi`, branch `main`); push ke `main` kini
   otomatis tayang dan CI GitHub Actions ikut berjalan.
3. **Bootstrap Oyabun** di SQL Editor proyek produksi memakai email asli
   (bukan akun uji).

Menambah variabel baru: `vercel env add <NAMA> --environment production`.

Jangan pernah menaruh service role key di variabel berawalan `NEXT_PUBLIC_`.

---

## 11. Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| "Konfigurasi Supabase belum lengkap" | `.env.local` belum diisi / server belum restart. |
| Login berhasil tapi selalu ke `/pending` | Profil masih `pending`; setujui lewat `/organization` atau bootstrap. |
| "Profil tidak dapat dibaca" | Trigger `handle_new_user`/migrasi belum berjalan, atau profil dihapus. Periksa tabel `profiles`; jalankan ulang migrasi. |
| Pendaftaran gagal "Database error saving new user" | Username duplikat atau trigger belum terpasang. Cek pesan di Supabase Auth logs. |
| Tombol Discord tidak muncul | `NEXT_PUBLIC_ENABLE_DISCORD_AUTH` bukan `true`, atau build env belum di-redeploy. |
| Link konfirmasi email mengarah ke localhost | Perbarui **Site URL** dan **Redirect URLs** Supabase. |
| Warning `middleware file convention is deprecated` | Sudah diperbaiki: berkas dipindah ke `src/proxy.ts` dengan ekspor `proxy()`. Jika muncul lagi, pastikan tidak ada `src/middleware.ts` yang tertinggal. |
| `activity_logs` tidak bisa dihapus | Memang by design (insert-only). |

---

## 12. Dokumentasi Tambahan

- [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md) — asumsi, keputusan, batasan.
- [`docs/HANDOVER.md`](docs/HANDOVER.md) — panduan serah terima proyek ke orang lain.
- [`docs/TESTING.md`](docs/TESTING.md) — hasil uji otomatis + checklist manual.
- [`docs/TEST_ACCOUNTS.md`](docs/TEST_ACCOUNTS.md) — akun uji Oyabun/Aniki/Ditolak
  (hapus sebelum produksi).
- [`supabase/bootstrap_oyabun.sql`](supabase/bootstrap_oyabun.sql) — bootstrap
  Oyabun pertama.