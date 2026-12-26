# Asumsi & Keputusan Fase 1

Dokumen ini mencatat keputusan yang diambil ketika spesifikasi memberi ruang
ambigu, beserta batasan yang diketahui. Semua keputusan dipilih dengan prinsip
paling aman untuk keamanan dan operasional organisasi.

## Proyek & Teknologi

1. **Lokasi proyek.** Proyek dibuat di subfolder `jigokubara-gumi/` di dalam
   direktori kerja, sesuai struktur yang diminta. Root aplikasi adalah folder
   tersebut.
2. **Versi Next.js.** `create-next-app` memasang **Next.js 16.5.1** (App Router,
   React 19, Turbopack, Tailwind CSS v4). Seluruh kode mengikuti API Next 16:
   `cookies()`, `params`, dan `searchParams` bersifat async.
3. **`middleware.ts` → `proxy.ts`.** Next 16 menandai konvensi `middleware`
   sebagai **deprecated** dan menggantinya dengan `proxy`. Proyek memakai
   **`src/proxy.ts`** dengan ekspor `proxy()` (sejajar dengan folder `app`;
   pada proyek ber-`src`, lokasi ini yang dijalankan Next 16; file di root tidak
   dieksekusi). Build menampilkannya sebagai `Proxy (Middleware)`. Logika sesi
   tetap di `src/lib/supabase/middleware.ts` (`updateSession`), jadi perubahan
   ini hanya nama berkas dan nama ekspor.
4. **shadcn/ui.** Inisialisasi memakai basis **Radix + preset Nova**. Komponen
   yang dipasang: button, input, label, form (dibuat manual agar tetap kompatibel
   dengan react-hook-form), card, badge, table, dialog, dropdown-menu, sheet,
   sonner, skeleton, avatar, separator, select, tabs, textarea, progress.
5. **Tailwind v4.** Tema memakai CSS variables di `src/app/globals.css`
   (`@theme inline`), bukan `tailwind.config.js`, karena Tailwind v4 tidak
   mewajibkan file config. Dark mode dipaksa lewat class `dark` pada `<html>`.
6. **Font.** Heading memakai **Cinzel**, isi memakai **Inter**, dimuat dengan
   `next/font/google`. Noto Serif JP disediakan sebagai fallback CSS, bukan font
   utama, agar ukuran bundle tetap wajar.

## Visual & Konten

7. **Logo resmi.** `public/images/jigokubara-logo.png` adalah ilustrasi asli
   (dioptimasi ke 1024px). `public/images/jigokubara-mark.png` adalah crop wajah
   + tanduk + topeng oni untuk sidebar/header. Favicon memakai crop lebih ketat
   dengan latar gelap dan garis emas (`src/app/icon.png`, `apple-icon.png`).
   Ganti aset tanpa mengubah nama file.
8. **Pola Jepang.** Seigaiha dipakai sebagai latar body beropasitas rendah;
   asanoha dipakai pada kartu/empty state. Keduanya SVG statis di
   `public/images/`.
9. **Format uang.** `Money` menampilkan `$15.000` memakai pemisah ribuan
   `id-ID`, tanpa desimal. Nilai `null`/tidak terdefinisi tampil
   **"Belum ditentukan"** dan tidak dihitung sebagai nol.
10. **Zona waktu.** Semua waktu ditampilkan dalam **Asia/Jakarta**.
11. **Bahasa.** Seluruh teks antarmuka, pesan validasi, pesan error database
    yang ditampilkan, dan dokumentasi berbahasa Indonesia. Nama rute/kode tetap
    bahasa Inggris sesuai spesifikasi.

## Autentikasi

12. **Konfirmasi email.** Perilaku mengikuti pengaturan Supabase. Jika
    konfirmasi email aktif, `signUp` tidak menghasilkan sesi; formulir
    menampilkan pesan "cek email". Jika nonaktif, pengguna langsung diarahkan ke
    `/pending`. Redirect email diarahkan ke `/auth/callback` lalu `/pending`.
    Alur ini memakai PKCE, sehingga tautan konfirmasi idealnya dibuka di browser
    yang sama dengan pendaftaran. Untuk kebutuhan lintas perangkat, sesuaikan
    template email Supabase agar memakai `token_hash` + `verifyOtp`.
13. **Login Discord.** Tombol hanya tampil bila
    `NEXT_PUBLIC_ENABLE_DISCORD_AUTH=true`. Flag ini tidak mengaktifkan provider;
    provider tetap harus dikonfigurasi di Supabase. Pengguna OAuth Discord yang
    baru otomatis mendapat profil `pending`; username diturunkan dari email.
14. **Rate limit.** Login dibatasi 5 percobaan / 15 menit per kombinasi IP+email;
    registrasi 5 percobaan / jam per IP. Implementasinya **in-memory per
    instance**, sehingga di Vercel serverless batas ini tidak konsisten antar
    instance dan hilang saat instance didaur ulang. Ini adalah perlindungan dasar,
    bukan pengganti rate limit terdistribusi (mis. Upstash) untuk produksi skala
    besar.
15. **Fail closed.** Jika sesi/profil gagal dibaca, pengguna diarahkan ke
    `/auth-error` dengan pesan jelas, bukan diberi akses. Middleware memeriksa
    status profil pada setiap request ke rute internal (satu query tambahan).
16. **Redirect setelah login.** Pengguna aktif selalu diarahkan ke `/dashboard`;
    pengguna nonaktif ke `/pending`. Parameter `next` pada URL login belum
    dipakai untuk mengembalikan pengguna ke halaman awal.
17. **Logout.** Logout tersedia di sidebar, halaman pending, dan halaman
    auth-error.

## Jabatan, Permission, dan Organisasi

18. **Aniki default** tepat sesuai daftar: `treasury.read`, `treasury.write`,
    `inventory.read`, `inventory.manage`, `catalog.manage`, `orders.review`,
    `deposits.review`, `deposits.rules`, `payroll.pay`. Aniki **tidak** mendapat
    `members.approve`, `members.manage`, `settings.manage`, dan `audit.read`.
19. **Oyabun** selalu dianggap memiliki seluruh permission di kode
    (`isOyabun` bypass) dan di database (`has_permission` memanggil
    `is_oyabun()`). Seed tetap mengisi seluruh 15 permission ke rank Oyabun.
20. **Organisasi.** Rute `/organization` dapat dibaca oleh pemegang
    `members.manage` atau Oyabun (sesuai tabel akses). Namun **semua aksi
    perubahan tetap hanya untuk Oyabun**, ditegakkan ulang di RPC database.
    Pengguna non-Oyabun melihat mode baca saja dan direktori anggota aktif
    (tanpa data sensitif).
21. **Larangan mengubah akun sendiri.** Oyabun tidak dapat mengubah jabatan atau
    status akunnya sendiri lewat RPC **maupun UPDATE tabel langsung**. Ini
    mencegah self-lockout. Baris akun sendiri ditandai "Akun Anda" di UI.
22. **Anggota aktif tanpa jabatan** diperlakukan sebagai anggota biasa: boleh
    dashboard, inventaris, order, setoran, pendapatan, pengumuman. Dashboard
    menampilkan jabatan "Anggota".
23. **Status `rejected`.** Penolakan lewat UI selalu memakai RPC
    `reject_member` dengan alasan wajib (min. 5 karakter). RPC
    `set_member_status(...,'rejected')` tetap tersedia sesuai spesifikasi dan
    mempertahankan alasan lama; jika kosong, dipakai alasan generik.
24. **Arsip.** Belum ada permission `archives.read` terpisah. Rute `/archives`
    memakai `archives.manage` (Oyabun selalu lolos). Jika nanti dibutuhkan akses
    baca terpisah, tambahkan permission baru.
25. **Pengumuman.** Semua anggota aktif boleh membaca halaman; permission
    `announcements.manage` disiapkan untuk fase berikutnya. Tabel pengumuman
    belum dibuat pada Fase 1.

## Database & Keamanan

26. **Tabel fase ini** hanya: `ranks`, `permissions`, `rank_permissions`,
    `profiles`, `activity_logs`, `organization_settings`. Tabel treasury,
    inventory, order, deposit, payroll belum dibuat; halamannya placeholder.
27. **RLS semua tabel aktif.** Referensi (`ranks`, `permissions`,
    `rank_permissions`) dapat dibaca pengguna terautentikasi. Profil hanya dapat
    dibaca sendiri atau oleh Oyabun. Daftar anggota aktif dibaca lewat view
    `active_member_directory` yang hanya mengekspos kolom non-sensitif
    (`id, ic_name, username, status, rank_id, created_at, rank_name`) dan hanya
    mengembalikan baris bagi anggota aktif. Ini menutup keterbatasan RLS yang
    tidak mendukung pembatasan kolom per baris.
28. **Guard profil.** Trigger `protect_profile_privileges` memblokir perubahan
    `status`, `rank_id`, `approved_by`, `approved_at`, dan `rejection_reason`
    oleh selain Oyabun, service role, atau admin SQL. RLS juga tidak memberikan
    policy INSERT/DELETE pada `profiles`.
29. **Audit log insert-only.** Tidak ada policy INSERT/UPDATE/DELETE; RPC
    `SECURITY DEFINER` yang menulis log. Trigger memblokir UPDATE, DELETE, dan
    TRUNCATE bahkan untuk pemilik tabel/service role. `actor_id` sengaja tidak
    memakai foreign key agar penghapusan akun tidak memaksa UPDATE log; UUID
    pelaku tetap tersimpan. Log bootstrap memiliki `actor_id = null` karena
    dijalankan dari SQL Editor.
30. **Isi log.** `before`/`after` menyimpan seluruh baris profil sebagai JSONB
    (termasuk email tidak ada di profil; hanya data profil). Untuk fase
    berikutnya, pertimbangkan meredaksi kolom sensitif jika diperlukan.
31. **Fungsi `SECURITY DEFINER`** memakai `set search_path = public, pg_temp`,
    dan execute dicabut dari `public`/`anon` kecuali `is_username_available`
    (dibutuhkan saat registrasi).
32. **Bootstrap Oyabun** tidak mengonfirmasi email. Pastikan email akun sudah
    dikonfirmasi (atau konfirmasi email dinonaktifkan) sebelum login. Skrip
    idempoten, tetapi setiap eksekusi menambah satu baris audit log
    `bootstrap.oyabun`.
33. **Service role** disediakan di `src/lib/supabase/admin.ts` (dengan
    `import "server-only"`), tetapi **belum dipakai** oleh fitur Fase 1. Tidak ada
    referensi ke `SUPABASE_SERVICE_ROLE_KEY` di bundle client.
34. **Pengujian database.** Migrasi, seed, RLS, trigger, dan RPC diuji otomatis
    memakai **PGlite** dengan mock skema `auth` Supabase
    (`npm run test:db`). Pengujian ini memvalidasi perilaku PostgreSQL, tetapi
    bukan pengganti uji pada proyek Supabase sungguhan (perbedaan ekstensi,
    PostgREST, dan Auth).
35. **Grant `service_role` eksplisit.** Supabase tidak selalu memasang default
    privileges pada tabel yang dibuat lewat SQL Editor. Migrasi `0003` karena itu
    memberi grant eksplisit ke `service_role` (`usage` schema, `all privileges`
    tabel/sequence, `execute` fungsi). Tanpa ini, REST API dengan secret key
    mengembalikan `403` (`PostgREST error=42501`). Aplikasi tetap berjalan tanpa
    grant ini karena semua akses pengguna memakai JWT + RLS; grant hanya
    dibutuhkan untuk klien admin server dan skrip verifikasi.
36. **Akun uji pengembangan.** Tiga akun uji (`oyabun.test@`, `pending.test@`,
    `aniki.test@`) dibuat untuk memverifikasi alur nyata. Kredensialnya lemah dan
    didokumentasikan di `docs/TEST_ACCOUNTS.md`. **Hapus sebelum produksi.**
37. **Format key Supabase baru.** Proyek pengembangan memakai **Publishable key**
    (`sb_publishable_...`) sebagai `NEXT_PUBLIC_SUPABASE_ANON_KEY` dan **Secret
    key** (`sb_secret_...`) sebagai `SUPABASE_SERVICE_ROLE_KEY`. Keduanya setara
    dengan `anon`/`service_role` format lama.

## Fase 2 — Brankas (keputusan)

38. **Autentikasi tetap email/password.** PRD v2 menyarankan Discord OAuth +
    verifikasi role bot. Itu ditunda: Fase 1 sudah punya alur email/password +
    persetujuan Oyabun yang teruji. Struktur `profiles.discord_id` disiapkan bila
    integrasi Discord ditambahkan nanti.
39. **Jabatan mengikuti PRD v2.** Tiga jabatan: Oyabun, Waka, Aniki. Izin
    operasional yang sebelumnya melekat pada Aniki dipindahkan ke Waka. Aniki
    kini hanya `inventory.read` dan `treasury.read`. Ini perubahan yang disengaja
    dan didokumentasikan di README.
40. **Rute mengikuti PRD v2 untuk modul baru.** `/brankas` dan `/kelola`
    ditambahkan. `/inventory` lama dialihkan (redirect) ke `/brankas`. Rute modul
    fase berikutnya masih memakai nama Fase 1 sampai modulnya dikerjakan.
41. **Stok dihitung dari riwayat, bukan kolom.** `stock_movements` menyimpan
    jumlah bertanda; view `item_stock` menjumlahkannya. Riwayat insert-only dan
    trigger `guard_stock_not_negative` mengunci baris barang sehingga dua
    transaksi serentak tidak dapat membuat stok negatif.
42. **`reserved_stock` disiapkan untuk Fase 3.** Saat ini view mengembalikan 0;
    order menunggu akan mengisi nilai ini, dan `available_stock` menjadi
    `physical_stock - reserved_stock` tanpa mengubah UI katalog.
43. **Jenis uang per barang.** PRD memakai "BERSIH/KOTOR"; UI menampilkannya
    sebagai **Uang Putih** dan **Uang Merah**. Satu barang hanya punya satu jenis
    uang, sesuai katalog PRD.
44. **Harga kosong berarti "Belum ditentukan".** 26 barang Haram dan Rolex belum
    punya harga patokan; disimpan sebagai `NULL`, bukan 0, agar tidak terbaca
    sebagai gratis.
45. **Katalog awal 54 item** di-seed di migrasi `0008`. Sejak migrasi `0011`,
    kategori brankas menjadi lima: **Disnaker (23)**, **Barang Haram (12)**,
    **Prepare (11)**, **Attachment (4)**, dan **Alat Rampok/Heist (4)**. Migrasi
    `0018` menambah **WM Pistol**, **DA Revolver**, dan **Mini SMG** ke Prepare,
    sehingga total menjadi **57 barang** dengan Prepare 14. Stok
    awal 0 karena PRD tidak menyebut jumlah stok; Waka mencatat restock pertama.
46. **Penulisan katalog hanya lewat RPC.** Tabel `categories`, `items`, dan
    `stock_movements` hanya memberi grant `SELECT` ke `authenticated`. Tidak ada
    policy INSERT/UPDATE/DELETE, sehingga audit log tidak bisa dilewati.
47. **Batas 200 barang per halaman di `/kelola`.** Katalog publik dipaginasi 24
    per halaman; halaman kelola memuat hingga 200 untuk kenyamanan operasional.
    Bila katalog tumbuh jauh lebih besar, perlu paginasi server-side.

## Fase 3 — Order (keputusan)

48. **Satu order bisa memuat beberapa barang**, tetapi UI saat ini membuat order
    per barang dari kartu katalog ("langsung membuat permintaan order", sesuai
    PRD 5.1). Tabel `order_items` sudah mendukung banyak baris sehingga keranjang
    bisa ditambahkan tanpa migrasi baru.
49. **Reservasi dihitung, bukan disimpan.** `reserved_stock` berasal dari jumlah
    `order_items` pada order `menunggu`. Tidak ada kolom cadangan yang bisa
    melenceng dari data order.
50. **Stok fisik hanya berubah saat ACC.** Membuat order tidak menulis
    `stock_movements`; ACC menulis pergerakan `order` bertanda negatif dengan
    `reference_id = order_id`.
51. **Total dipisah per jenis uang.** Satu order dapat memuat barang Uang Putih
    dan Uang Merah sekaligus, sehingga disimpan sebagai `total_bersih` dan
    `total_kotor`, bukan satu kolom.
52. **Harga `NULL` tidak dihitung.** Barang tanpa harga patokan membuat subtotal
    kosong dan total tidak bertambah; Waka mengonfirmasi harga saat serah terima
    di game.
53. **Guard stok diperketat.** Selain menolak stok negatif,
    `guard_stock_not_negative` kini menolak koreksi yang membuat stok fisik turun
    di bawah jumlah yang sedang dicadangkan.
54. **Rate limit order** 10 permintaan per menit per pengguna, in-memory per
    instance (sama seperti rate limit autentikasi).

## Selisih dengan PRD v1.0 (dokumen PDF)

55. **Jabatan.** PRD v1.0 menetapkan jabatan aplikasi hanya **Oyabun** dan
    **Aniki**, dengan Waka dipetakan ke Aniki. Atas keputusan pengguna, jabatan
    **Waka tetap dipertahankan** sebagai pengelola operasional. Ini penyimpangan
    yang disengaja terhadap PRD.
56. **Kategori inventaris.** PRD v1.0 menyebut dua kategori utama (Disnaker dan
    Barang Haram). Atas keputusan pengguna, kategori menjadi **lima**: Disnaker,
    Barang Haram, Prepare, Attachment, dan Alat Rampok/Heist.
    - Prepare memuat perlengkapan senjata: senjata, amunisi, dan vest/armor.
    - Attachment memuat empat attachment senjata.
    - Alat Rampok/Heist memuat Thermite, USB Virus, Alat Peretas, dan Lockpick.
    - Kategori "Hasil Jewelry" dihapus; Rolex dipindah ke Barang Haram.
57. **Rute.** PRD v1.0 memakai `/inventory`, `/orders`, `/orders/requests`.
    Aplikasi memakai `/brankas`, `/order`, `/permintaan` (keputusan sebelumnya).
    Rute lama dialihkan otomatis, jadi tidak ada tautan mati.
58. **Katalog.** PRD v1.0 hanya memuat 25 barang Haram dan menyatakan USB Virus,
    attachment, serta Rolex belum masuk katalog aktif. Karena kategori
    Attachment dan Alat Rampok/Heist diminta, item tersebut tetap dipertahankan
    (total 57 barang setelah penambahan WM Pistol, DA Revolver, dan Mini SMG).

## Fase 4 — Treasury (keputusan)

59. **Saldo tidak disimpan di kolom.** `treasury_overview` menghitung saldo dari
    transaksi berstatus `disetujui`, sehingga tidak mungkin melenceng dari buku
    besar. Ini menggantikan kolom `balance` yang bisa diubah manual.
60. **Pemasukan/pengeluaran/setoran langsung disetujui**, karena dicatat oleh
    pemegang `treasury.write` sebagai bukti transaksi yang sudah terjadi di game.
    Hanya **penarikan** yang butuh persetujuan Oyabun, sesuai PRD.
61. **Penarikan menunggu tidak mengurangi saldo.** Saldo berkurang tepat satu
    kali saat Oyabun menyetujui; penolakan tidak mengubah saldo.
62. **Pengaju boleh membatalkan pengajuannya sendiri**, sehingga tidak ada
    pengajuan menggantung. Oyabun juga dapat membatalkan.
63. **Transaksi keuangan immutable.** Trigger menolak perubahan `account_id`,
    `type`, `amount`, `description`, `reference`, `created_by`, `created_at`,
    serta seluruh DELETE/TRUNCATE. Koreksi dilakukan dengan transaksi baru.
64. **`created_by`/`decided_by` tanpa FK**, agar riwayat keuangan tetap utuh
    bila akun anggota dihapus.
65. **Aniki memegang `treasury.read`** sehingga dapat melihat saldo, tetapi
    tidak dapat mencatat transaksi (`treasury.write` hanya Oyabun dan Waka).

## Fase 5 — Setoran Wajib & Payroll (keputusan)

66. **Periode dihitung di zona waktu Jakarta.** `deposit_period_bounds()`
    menghasilkan `period_start`/`period_end` bertipe `date`; harian = hari itu,
    mingguan = Senin–Minggu. Batas periode disimpan pada setoran agar riwayat
    tidak berubah ketika aturan diubah.
67. **Harga setor wajib diisi sebelum menyetor.** Barang tanpa `deposit_price`
    ditolak saat submit dengan pesan yang meminta pengelola mengaturnya. Ini
    mencegah pendapatan tercatat nol tanpa disadari.
68. **Nilai setoran adalah snapshot.** `unit_price` dan `value` disimpan saat
    setoran dibuat, sehingga perubahan harga setor tidak mengubah pendapatan lama.
69. **Verifikasi = satu transaksi.** Menyetujui setoran mengubah status, menulis
    `stock_movements` tipe `setoran`, dan menambah pendapatan sekaligus.
70. **Setoran tidak dapat dibatalkan anggota.** Riwayat setoran insert-only;
    kesalahan dikoreksi lewat mekanisme pengelola dan tercatat di audit log.
    Ini berbeda dari order yang masih bisa dibatalkan selama menunggu.
71. **Pembayaran payroll mengunci setoran.** `deposits.payroll_id` diisi saat
    dibayar, dan trigger menolak perubahan `payroll_id` setelah terisi.
72. **Tidak dapat membayar pendapatan sendiri**, meskipun pemegang
    `payroll.pay`. Oyabun membayar Waka, Waka membayar Aniki.
73. **`earnings_overview` berjalan sebagai owner.** View membatasi baris:
    pemegang `payroll.pay` melihat semua anggota, anggota lain hanya dirinya.
    Tanpa ini Waka tidak bisa melihat rekap karena RLS `profiles` membatasi
    baca ke profil sendiri.
74. **Tanpa denda otomatis.** Keterlambatan hanya ditandai `terlambat` pada
    progres, sesuai keputusan PRD bahwa tidak ada potongan saldo.

## Fase 6 — Deposit/Withdraw (keputusan)

75. **Order Saya menjadi Deposit/Withdraw.** Halaman `/order` berganti nama
    menjadi **Deposit/Withdraw** dengan tiga tab: **Setor**, **Ambil**, dan
    **Riwayat**. Rute tetap `/order` agar tautan lama tidak mati.
76. **Hanya Disnaker & Barang Haram yang disetor.** Kedua kategori ditandai
    `items.is_sellable = false` dan `sell_price` dikosongkan, sehingga tidak
    muncul sebagai barang jualan dan tidak bisa diambil lewat order.
77. **Prepare, Attachment, dan Alat Rampok/Heist dapat diambil.** Ketiganya
    ditandai `is_sellable = true`. Alat Rampok/Heist dapat diambil tetapi belum
    punya harga jual sampai Waka mengisinya di Kelola Barang.
78. **Stok brankas ditampilkan per pcs.** Isi paket dibaca dari
    `pack_contents` ("100 Pcs" = 1 paket berisi 100 pcs). View `item_stock`
    menambah `pack_size`, `physical_pcs`, `reserved_pcs`, dan `available_pcs`.
    Untuk barang tanpa keterangan isi, 1 satuan = 1 pcs.
79. **Setoran tetap dicatat per satuan (paket/pcs).** `deposits.quantity`
    memakai satuan barang, bukan pcs, sesuai keputusan pengguna: brankas
    menampilkan pcs, setoran memakai paket.
80. **Setoran tanpa aturan tetap diterima.** `submit_deposit` kini mengizinkan
    barang setoran yang belum punya aturan aktif; setoran tetap menambah stok
    dan pendapatan, tetapi tidak dihitung ke target periode. Barang jualan
    ditolak saat disetor.
81. **Nilai stok memakai harga jual atau harga setor.** `stock_value` memakai
    `coalesce(sell_price, deposit_price)` agar stok Disnaker/Haram tetap punya
    nilai meskipun tidak dijual.
82. **Ikon barang disimpan di `items.image_path`.** Migrasi `0017` mengisi jalur
    ke `public/images/item-inventory` untuk 39 dari 54 barang, lalu migrasi
    `0018` menambah tiga senjata baru yang sekaligus membawa ikonnya. Migrasi
    `0029` mengganti ikon 12 barang dengan versi baru 128×128 (tiga peluru,
    Alat Peretas, Kulit Babi, tiga bibit, Singkong Mentah, dan tiga Paketan).
    `0017` hanya mengisi yang masih kosong, sedangkan `0029` sengaja menimpa
    karena memang mengganti ikon. Barang tanpa berkas gambar memakai ikon
    kategori sebagai penanda.
83. **Ikon tidak memakai optimizer Next.** Berkasnya sudah webp kecil (1–7 KB),
    jadi `unoptimized` menghindari permintaan `/_next/image` yang tidak memberi
    manfaat. Nama berkas tidak boleh diawali titik: Next menolaknya sebagai file
    tersembunyi (HTTP 400).
84. **Tiga senjata baru di Prepare.** Migrasi `0018` menambah **WM Pistol**
    (`wm-pistol.webp`), **DA Revolver** (`weapon_da.webp`), dan **Mini SMG**
    (`weapon_minismg.webp`) sebagai sub-kategori Senjata dengan `is_sellable`
    aktif. Harga jual dikosongkan karena PRD tidak menyebutkannya; Waka mengisi
    lewat Kelola Barang. Urutan Prepare dirapikan: Senjata (1–6), Armor (7–9),
    Amunisi (10–14).
85. **Dua senjata berat di Prepare.** Migrasi `0019` menambah **Heavy Sniper
    MK2** (`weapon_heavysniper_mk2.webp`) dan **Assault Rifle MK2**
    (`weapon_assaultrifle_mk2.webp`) dengan aturan yang sama. Prepare kini berisi
    16 barang dan katalog total 59 barang.
86. **Satu halaman untuk dua antrean.** `/persetujuan` menggabungkan permintaan
    withdraw dan verifikasi setoran dalam dua tab (`tab=withdraw` dan
    `tab=setoran`) dengan sub-tab status masing-masing. `/permintaan` dan
    `/deposits/review` dialihkan ke halaman ini agar tautan lama tetap hidup.
    Tab yang tidak diizinkan tampil nonaktif, bukan disembunyikan, supaya
    pengelola tahu izin mana yang belum dimiliki.
87. **Istilah Deposit/Withdraw.** Seluruh antarmuka barang memakai **deposit**
    dan **withdraw**, bukan "setor" dan "ambil", agar konsisten dengan nama
    halamannya. Pengecualian yang disengaja: **Setoran Wajib** (`/deposits`)
    tetap memakai kata "setoran" karena itu kewajiban anggota, bukan aksi
    memindahkan barang. Dialog deposit membaca prop `mode` sehingga labelnya
    menyesuaikan konteks halaman.
88. **Brankas hanya untuk melihat stok.** Tombol deposit/withdraw dihapus dari
    `/brankas`; semua aksi dipusatkan di `/order` agar tidak ada dua jalur yang
    harus dijaga konsisten.
89. **Deposit/withdraw banyak barang sekaligus.** Satu kiriman memuat hingga 20
    jenis barang. Deposit memakai RPC `submit_deposits()` dan menyimpan
    `batch_id` yang sama untuk semua barisnya; withdraw memakai `create_order()`
    yang sejak awal sudah mendukung banyak `order_items`.
90. **Catatan wajib, bukti opsional.** Catatan minimal 5 karakter agar Waka tahu
    konteksnya (mis. "Wd prepare perang lawan KKMC"). Screenshot bukti bersifat
    opsional; bila diunggah, berkas disimpan di bucket privat `bukti` pada
    folder `<user_id>/` dan ditampilkan lewat signed URL 1 jam. RPC menolak
    `proof_path` yang tidak diawali id pengunggah.
91. **Dua harga jual.** Barang withdraw dapat punya harga Uang Putih
    (`sell_price`) dan Uang Merah (`sell_price_kotor`). Harga lama pada barang
    ber-`currency = 'kotor'` dipindah ke `sell_price_kotor` agar tidak terbaca
    sebagai harga Uang Putih. `create_order()` menerima `currency` per baris dan
    menolak bila harga mata uang itu kosong.
92. **Bucket `bukti` privat.** Policy storage: anggota hanya dapat menulis dan
    menghapus di foldernya sendiri, seluruh anggota aktif dapat membaca. Migrasi
    `0020` melewati bagian ini bila proyek tidak memakai Supabase Storage.
93. **Satu kartu per kiriman deposit.** Baris setoran dengan `batch_id` dan
    status yang sama digabung menjadi satu kartu di `/persetujuan`, sehingga
    catatan dan bukti screenshot tidak tampil berulang untuk tiap barang.
    Verifikasi dan penolakan berlaku untuk seluruh baris dalam batch sekaligus;
    bila satu baris gagal (mis. sudah diproses pengguna lain), sisanya tetap
    diproses dan hasilnya dilaporkan ke Waka.

## Fase 7 — Arsip & Pengumuman (keputusan)

98. **Pengumuman dibaca semua anggota aktif.** Tabel `announcements` dengan RLS
    `is_active_member()`; akun pending/rejected tidak melihat apa pun. Penulisan
    hanya lewat RPC `save_announcement` / `delete_announcement` yang memeriksa
    `announcements.manage`, sehingga Oyabun dan Waka bisa mengelola.
99. **Sematkan menentukan urutan.** `is_pinned` mengurutkan lebih dulu, lalu
    `published_at` terbaru. Dashboard menampilkan tiga teratas dan menautkan ke
    `/announcements`.
100. **Pengumuman tidak dapat dihapus oleh anggota.** Tidak ada policy DELETE
    untuk `authenticated`; penghapusan hanya lewat RPC yang mencatat audit log
    (`announcement.delete`) berisi salinan data sebelum dihapus.
101. **Arsip memakai bucket privat `arsip`.** Metadata di
    `public.archive_documents`, berkas di storage dengan batas 20 MB. Unduhan
    memakai signed URL berlaku 1 jam; bila bucket belum ada, kartu tetap tampil
    dengan label "Tautan belum tersedia" alih-alih error.
102. **Berkas arsip harus di folder pengunggah.** RPC menolak `p_file_path` di
    luar `<uid>/`, sama seperti bukti deposit/withdraw. Saat dokumen dihapus,
    RPC mengembalikan jalur berkas agar server dapat membersihkan storage.
103. **Kategori arsip dibatasi empat nilai** (`Dokumen`, `Peraturan`,
    `Keuangan`, `Lainnya`) lewat CHECK constraint agar filter tetap konsisten.
104. **Penggantian berkas bersih.** Saat mengunggah berkas baru untuk dokumen
    lama, berkas baru diunggah lebih dulu; bila metadata gagal disimpan, berkas
    baru dihapus kembali, dan berkas lama baru dihapus setelah metadata berhasil
    diperbarui.

## Landing page publik (keputusan)

- **`/` menjadi landing page, bukan pengalihan.** Sebelumnya `/` langsung
  me-redirect ke `/dashboard`. Sekarang `/` menampilkan halaman pengantar publik
  yang menautkan ke `/login` serta `/register`. `/` ditambahkan ke
  `PUBLIC_ROUTES` di middleware sehingga pengunjung tanpa sesi tidak dipaksa ke
  `/login`.
- **Anggota aktif tetap diarahkan ke dashboard.** `/` masuk daftar
  `AUTH_ROUTES`, jadi pengguna berstatus `active` yang membuka `/` tetap
  dipindahkan ke `/dashboard`. Akun pending tetap diarahkan ke `/pending`.
- **Konten landing statis dan ringkas.** Tanpa query Supabase dan tanpa data
  dinamis. Hanya label "FiveM Kotakita", judul emas satu baris
  "Jigokubara-Gumi.", motto Jepang 美しいものは破壊的でもある ("yang indah juga
  bersifat merusak") sebagai aksen tipografi, dan dua tombol. Tidak ada paragraf
  pengantar, daftar modul, footer, maupun catatan kaki; halaman dirender statis.
- **Motto Jepang memakai font serif sistem.** Utility `.font-jp` di
  `globals.css` memakai Yu Mincho/Hiragino Mincho ProN/Noto Serif JP agar glyph
  kanji tampil sebagai mincho, bukan sans. Teks diberi `lang="ja"` supaya
  pemilih font dan pembaca layar menanganinya sebagai bahasa Jepang. Motto ini
  dekoratif, bukan terjemahan resmi apa pun.
- **Header memuat dua identitas: organisasi dan server.** Kiri lambang
  Jigokubara (`jigokubara-mark.png`) di dalam kotak berbingkai emas, disertai
  nama organisasi dan subjudulnya. Kedua header — beranda dan halaman akses —
  memakai satu komponen yang sama, `components/layout/brand-lockup.tsx`, supaya
  bentuknya benar-benar identik dan bisa terbang sebagai satu kesatuan (lihat
  butir penerbangan identitas). Kanan logo Kotakita (`KOTAKITA.1.png`) apa
  adanya, monogram KK dengan tulisan "KOTAKITA" di bawahnya. Keduanya setinggi
  44px di kedua halaman supaya tepi atas dan bawah sejajar; pemisah emas tipis
  di antaranya hanya tampil mulai `sm`. Logo Kotakita memakai `priority` karena
  berada di atas lipatan. Di beranda keduanya tidak ditautkan (bukan link)
  karena halaman itu memang beranda; di panel akses lambang Jigokubara
  menautkan kembali ke `/`. Komponen Kotakita diekstrak ke
  `components/layout/kotakita-logo.tsx` supaya header halaman akses memakai
  ukuran dan efek yang sama.
- **Header halaman akses meniru header beranda.** Lambang Jigokubara selalu di
  kiri atas panel kiri. Logo Kotakita selalu di sisi kanan: pada `lg` ke atas ia
  menjadi baris pertama kolom form dengan `justify-end`, sehingga duduk di kanan
  atas sejajar tinggi dengan header panel kiri; di bawah `lg` logo Jigokubara
  serta Kotakita berbagi satu baris (`justify-between`) di atas kartu form.
  Baris Kotakita sengaja ikut alur tata letak (bukan `absolute`) agar kartu form
  yang tinggi — misalnya halaman daftar — tidak pernah menimpanya. Kartu form
  sendiri berada dalam kolom `flex-1` sehingga halaman tetap bisa digulir tanpa
  memotong bagian atas.
- **Panel kiri halaman akses hanya memuat identitas, tanpa daftar fakta.** Label
  "FiveM Kotakita", judul emas, dan motto Jepang disusun sebagai gema beranda
  dan diletakkan di tengah tinggi panel (`my-auto`), tanpa blok keterangan
  "Jabatan / Prinsip / Akses" di bagian bawah. Ketiga baris itu dibuang karena
  isinya mengulang hal yang sudah tersirat dari halaman itu sendiri dan membuat
  panel terasa seperti brosur. Menghapusnya juga membuat tinggi panel tidak lagi
  bergantung pada teks tambahan, sehingga kotak tujuan penerbangan identitas
  tetap stabil di berbagai tinggi layar.
- **Kolom form membesar dengan halus saat pindah ke halaman pendaftaran.**
  Halaman masuk memakai kartu selebar `max-w-md` (28rem); halaman pendaftaran
  melebar ke `max-w-xl` (36rem) karena memuat baris dua kolom Nama IC +
  Username. Karena layout `(auth)` tetap terpasang saat berpindah antara
  `/login` dan `/register`, `components/auth/auth-form-frame.tsx` dapat
  menganimasikan perubahan itu: lebar dan tinggi bingkai lewat transisi CSS,
  tinggi kartu lewat Web Animations API (tinggi `auto` tidak bisa ditransisikan
  CSS), keduanya 520ms dengan `cubic-bezier(0.22, 1, 0.36, 1)`. Arah
  sebaliknya (register → login) memakai jalur yang sama sehingga kartu
  menyusut mulus. Saat diam, ukuran dicatat ulang lewat `ResizeObserver`.
  Perubahan ukuran ini hanya terjadi antarhalaman akses; penerbangan identitas
  dari/ke beranda tidak terpengaruh karena bingkai baru dipasang setelah rute
  akses termount.
- **Kolom isian halaman akses memakai label mengapung, tanpa placeholder.**
  `components/auth/floating-field.tsx` menggantikan label-di-atas + placeholder
  pada keempat formulir akses (masuk, daftar, lupa sandi, atur ulang sandi).
  Nama kolom ("Email", "Kata Sandi", "Nama IC", dst.) tampil di dalam kolom
  seperti placeholder; saat kolom diklik atau sudah berisi, tulisan itu meluncur
  naik ke baris di atas kolom dan berubah menjadi emas. Baris label selalu
  dicadangkan (`pt-5`) supaya kolom di bawahnya tidak bergeser. Deteksi kosong
  memakai `:placeholder-shown` dengan `placeholder=" "` (satu spasi tak
  terlihat) agar tidak perlu state React tambahan. Tautan "Lupa kata sandi?"
  menempati ujung kanan baris label kolom kata sandi.
- **Perpindahan beranda ↔ halaman akses memakai penerbangan identitas.** Bukan
  halaman yang bergeser, melainkan tiga elemen identitas yang benar-benar
  berpindah tempat, masing-masing ke posisi yang memang ia tempati di halaman
  tujuan:

  | nama | elemen | dari → ke |
  | --- | --- | --- |
  | `emblem` | lambang `jigokubara-logo.png` | kolom kanan beranda → latar panel kiri akses |
  | `brandmark` | lambang + nama organisasi di header | kiri atas beranda → kiri atas panel |
  | `eyebrow` | label "FiveM Kotakita" + garis emasnya | kolom kiri beranda → atas judul panel |
  | `wordmark` | judul emas "Jigokubara-Gumi." | judul beranda → judul panel |
  | `motto` | 美しいものは破壊的でもある | bawah judul beranda → bawah judul panel |
  | `kotakita` | logo server | kanan atas beranda → kanan atas kolom form |

  Cara kerjanya ada di `components/layout/brand-flight.tsx`:
  - setiap elemen diberi `data-flight="nama"`; `BrandFlight` mendengarkan klik
    tautan di fase capture, lalu mengukur kotak asal keenamnya sebelum navigasi;
  - begitu rute baru ter-mount, `useLayoutEffect` mengukur kotak tujuan **sebelum
    peramban menggambar**, menandai elemen tujuan `data-flight-settled`, dan
    menyembunyikan aslinya lewat `html[data-flight-hide~="nama"]`;
  - satu lapisan `position: fixed` per elemen meluncur dari kotak asal ke kotak
    tujuan (`motion`, 780ms, `cubic-bezier(0.65, 0, 0.35, 1)`), lalu dilepas
    pada frame yang sama saat elemen asli ditampilkan — jadi tidak pernah ada
    dua salinan yang terlihat;
  - lambang punya dua wajah (utuh + kurung sudut di beranda, terpotong dan
    diredupkan di panel) yang saling silang-pudar; judul, label, dan motto
    menganimasikan `font-size`/`line-height`/`letter-spacing` sungguhan, bukan
    `transform: scale`, supaya hurufnya tetap tajam; garis emas di depan label
    ikut dianimasikan lebarnya; logo Kotakita memakai URL gambar yang sedang
    tampil; lambang + nama organisasi cukup bergeser karena bentuknya memang
    sama di kedua halaman.

  Beberapa hal yang membuatnya tidak berkedip:
  - `data-flight-settled` mematikan `fade-up` pada elemen tujuan **dan**
    `anim-draw` pada garis label, karena keduanya sudah diperankan lapisan
    melayang; tanpa itu garis akan tumbuh dua kali;
  - `data-flight-hide` juga memakai `animation: none !important`, sebab lambang
    beranda mengapung (`anim-float`) — kotak yang diukur harus kotak diam;
  - atribut sembunyi baru dilepas setelah lapisan benar-benar hilang dari DOM;
  - penerbangan dilewati di bawah `lg` (panel kiri tidak ada), saat kotak asal
    dan tujuan sama, dan di rute tanpa identitas lengkap.

  Gerak ini **tidak** dimatikan oleh `prefers-reduced-motion`, karena ia
  satu-satunya penanda perpindahan halaman; efek berulang seperti denyut dan
  kilau tetap dimatikan lewat `globals.css`.
- **Lambang organisasi menjadi fokus visual.** `jigokubara-logo.png` dipakai
  besar di kolom kanan (desktop) atau di atas teks (ponsel), dengan glow dan
  bingkai sudut emas. Tata letak dua kolom baru aktif pada `lg`, di bawahnya
  konten menumpuk satu kolom.
- **Animasi hiasan memakai CSS murni.** Keyframe `fade-up`, `drift`,
  `float-y`, `turn`, `ember`, `scan`, dan `draw-x` didefinisikan di
  `globals.css`; satu-satunya pustaka animasi adalah `motion`, dipakai khusus
  oleh penerbangan identitas antarhalaman.
- **Animasi berulang hanya hiasan latar.** Cahaya ungu/emas yang mengalir,
  bara kecil, garis pemindai di bawah header, dan lambang yang mengapung.
  Semuanya `pointer-events-none` atau elemen dekoratif sehingga tidak menangkap
  klik dan tidak mengubah tata letak.
- **Animasi berulang dan animasi masuk mati bila `prefers-reduced-motion:
  reduce`.** Konten tetap tampil penuh karena animasi hanya menambah
  transparansi awal, bukan menyembunyikan elemen secara permanen. Pengecualian:
  penerbangan identitas antarhalaman tetap berjalan (lihat di atas).
- **Konten tetap terbaca tanpa JavaScript.** Teks dan tautan dirender di server;
  animasi hanya hiasan.

## Fase 8 — Master Data & Pengaturan (keputusan)

107. **`/master` menjadi pusat data acuan, bukan duplikat Kelola Barang.**
     Perubahan katalog (barang, kategori, harga, stok) tetap di `/kelola` agar
     hanya ada satu tempat menulis. `/master` menampilkan kesehatan katalog,
     mengelola aturan setoran, dan memuat matriks jabatan × izin sebagai rujukan.
108. **Panel "Perlu dilengkapi" menghitung dari data nyata.** Barang aktif yang
     dapat dijual tanpa `sell_price`/`sell_price_kotor`, dan barang setoran tanpa
     `deposit_price`, dihitung terpisah karena masing-masing memblokir transaksi
     berbeda. Angka ini bukan peringatan kosmetik: withdraw atau deposit barang
     tersebut memang akan ditolak RPC.
109. **Matriks izin menandai Oyabun selalu penuh.** Oyabun tidak disimpan di
     `rank_permissions` (ia memakai `is_oyabun()`), sehingga kolomnya diisi
     centang dengan gaya berbeda dan keterangan agar tidak disalahartikan sebagai
     hasil pemetaan tabel.
110. **Pengaturan memakai whitelist kunci.** `save_organization_settings` hanya
     menerima `org_name`, `org_tagline`, `org_logo_url`, dan `contact_discord`,
     memvalidasi panjang serta skema URL logo, lalu menulis audit log
     `settings.update`. Kunci asing ditolak agar tabel tidak menjadi tempat
     sampah data.
111. **Branding benar-benar dipakai.** Layout dashboard membaca pengaturan dan
     meneruskannya ke `Logo` (nama, tagline, logo) serta footer (nama, tagline,
     kontak Discord). Perubahan disimpan dengan `revalidatePath("/", "layout")`
     sehingga seluruh shell ikut segar tanpa perlu login ulang.
112. **Halaman login tetap memakai logo bawaan.** Policy `organization_settings`
     hanya untuk anggota aktif, sehingga rute publik tidak membacanya.

## Status pembayaran setoran (keputusan)

113. **Lunas/Hutang pada setoran berarti nilai setorannya, bukan uang
     pembelian.** Anggota yang menyerahkan barang berhak menerima nilai setoran.
     `hutang` (bawaan) berarti nilainya belum dibayar dan masuk antrean
     Pendapatan; `lunas` berarti uangnya sudah diterima tunai saat serah terima.
     Istilahnya sengaja sama dengan withdraw agar satu bahasa di seluruh UI.
114. **Kolom memakai enum `order_payment_status` yang sudah ada** (`lunas`/
     `hutang`) alih-alih enum baru, sehingga tidak ada dua definisi yang bisa
     menyimpang.
115. **Lunas bersifat final.** Trigger `protect_deposit` menolak perubahan dari
     `lunas` kembali ke `hutang`, agar status pembayaran tidak bisa diubah
     diam-diam lewat UPDATE langsung. Membatalkan pelunasan berarti koreksi
     manual oleh pengelola, bukan fitur UI.
116. **`pay_payroll` hanya membayar setoran hutang.** Setoran yang sudah lunas
     tidak ikut dihitung, sehingga anggota tidak dibayar dua kali. Setelah
     dibayar lewat Payroll, statusnya otomatis menjadi `lunas`.
117. **`settle_deposit_payment` untuk pembayaran tunai di luar Payroll.** Butuh
     izin `deposits.review`, hanya berlaku untuk setoran `diverifikasi`, menolak
     setoran sendiri, dan menulis audit `deposit.settle` berisi before/after.
118. **Fallback kolom lama.** Bila database belum menjalankan migrasi `0025`,
     query setoran otomatis mengulang tanpa `payment_status` dan menampilkan
     nilai bawaan `hutang`, sehingga halaman tidak error sebelum migrasi
     dijalankan.

## Fase 11 - Ekspor CSV & Dashboard Statistik (keputusan)

124. **Ekspor CSV lewat route handler, bukan Server Action.** Berkas diunduh
     dari `GET /api/export/[dataset]`; Server Action tidak bisa mengembalikan
     unduhan berkas. Karena route handler tidak ikut navigasi klien, tombol
     ekspor memakai `<a download>`, bukan `<Link>`.
125. **Izin diperiksa di route handler.** Tautan unduhan di UI hanya kenyamanan.
     Dataset `transaksi`, `stok`, dan `audit` menolak akun tanpa izin (403).
     Untuk `withdraw`, `setoran`, dan `payroll`, pemegang izin tinjau
     (`orders.review`, `deposits.review`, `payroll.pay`) mendapat seluruh data,
     anggota lain hanya barisnya sendiri — sama seperti batas RLS.
126. **Format CSV: koma, CRLF, BOM UTF-8.** BOM membuat Excel membaca huruf
     beraksen dan tanda baca Indonesia dengan benar. Pemisah koma dipilih agar
     berkas tetap standar RFC 4180; pengguna dengan locale Excel Indonesia yang
     memakai titik koma perlu membuka lewat *Data → From Text/CSV*.
127. **Anti CSV injection.** Sel yang diawali `=`, `+`, `@`, tab, atau CR diberi
     apostrof. Angka negatif (`-1500`) sengaja dibiarkan agar tetap terbaca
     sebagai angka, sedangkan teks berawalan tanda hubung tetap diamankan.
128. **Ekspor dibatasi ±20.000 baris.** Pengambilan data memakai perulangan
     halaman berukuran 500 (maksimal 40 halaman). Ini jauh di atas volume
     operasional organisasi, tetapi mencegah satu permintaan menahan server
     terlalu lama.
129. **Dashboard memakai view yang sudah ada.** Estimasi nilai stok dan
     hitungan status diambil dari `item_stock` (`stock_value`, `stock_status`),
     bukan kolom saldo baru. Widget hanya dirender untuk pemegang
     `inventory.read` / `treasury.read`, sehingga anggota biasa tidak menerima
     angka yang bukan haknya.
130. **Waktu pada CSV memakai WIB berformat `YYYY-MM-DD HH:MM`.** Format ini
     terbaca manusia sekaligus tetap urut bila kolomnya diurutkan sebagai teks.

## Fase 12 - Filter Riwayat & Ambang Stok (keputusan)

131. **Rentang tanggal memakai batas hari WIB.** `created_at` bertipe
     `timestamptz`, sedangkan pengguna membaca tanggal menurut jam organisasi.
     `dari` dikonversi ke `T00:00:00+07:00` dan `sampai` ke
     `T23:59:59.999+07:00`, sehingga satu hari penuh ikut terambil dan tidak ada
     transaksi yang terlewat karena selisih UTC.
132. **Parameter tanggal divalidasi ketat `YYYY-MM-DD`.** Nilai lain (mis.
     `11-12-2026`, `kemarin`, atau `2026-12-11T00:00:00Z`) diabaikan, bukan
     diteruskan ke database. Ini mencegah query gagal hanya karena URL diubah
     manual.
133. **Filter "pembuat" memakai direktori anggota aktif.** Kolom `created_by`
     tidak memakai foreign key (riwayat keuangan harus tetap utuh bila akun
     dihapus), jadi daftar pilihan diambil dari `active_member_directory`.
     Transaksi dari akun nonaktif tetap tampil di riwayat, hanya tidak bisa
     dipilih sebagai filter.
134. **Ambang stok minimum diisi lewat migrasi `0030`.** Sebelumnya semua
     `min_stock` bernilai 0 sehingga status **Menipis** tidak pernah muncul dan
     peringatan dashboard hanya menampilkan barang habis. Nilai awal: 3 paket
     untuk barang curah Disnaker, 10 pcs untuk Barang Haram, dan 2 pcs untuk
     Prepare/Attachment/Alat Rampok. Angka ini bukan aturan bisnis baku —
     Waka dapat mengubahnya per barang lewat Kelola Barang. Migrasi hanya
     mengisi yang masih 0, dan paket setoran (`is_bundle`) dilewati karena
     tidak punya stok sendiri.
135. **Migrasi `0031` melengkapi ambang untuk satuan lain.** `0030` memakai
     pasangan kategori+satuan (`paket`/`pcs`), sehingga barang yang satuannya
     diubah manual menjadi `clip` — ditemukan pada Peluru .44 Magnum di
     database live — tidak pernah mendapat ambang. `0031` mengisi ambang per
     kategori tanpa melihat satuan, tetap hanya untuk `min_stock = 0` dan
     bukan paket setoran, jadi aman dijalankan berulang dan tidak menimpa
     angka yang sudah diatur manual.

136. **Pemulihan kata sandi tidak membocorkan email terdaftar.** Permintaan
     tautan selalu dijawab dengan kalimat umum, baik email ada maupun tidak.
     Batasnya 3 permintaan per jam per IP+email. Galat koneksi dan batas laju
     Supabase tetap ditampilkan apa adanya supaya pengguna tidak salah paham.
137. **Dua jalur tautan pemulihan.** `/auth/callback` (PKCE bawaan Supabase)
     hanya berhasil bila tautan dibuka di peramban yang sama dengan permintaan.
     Karena anggota sering membuka email di ponsel, `/auth/confirm` menerima
     `token_hash` dan memverifikasinya langsung ke Supabase sehingga bisa
     dibuka dari perangkat mana pun. Keduanya tersedia; memilih yang mana
     ditentukan oleh template email *Reset Password* di Supabase.
138. **Halaman atur ulang sandi butuh sesi pemulihan.** `/atur-ulang-sandi`
     memeriksa `auth.getUser()`; tanpa sesi pengguna dialihkan ke
     `/lupa-sandi`. Setelah sandi tersimpan, sesi diakhiri dan pengguna
     diarahkan ke `/login?pesan=sandi`. Akun `pending`/`suspended` boleh
     memulihkan sandi tanpa mengubah status profilnya.
139. **Token pemulihan datang di fragmen URL.** Supabase mengirim
     `#access_token=…&type=recovery`; fragmen tidak pernah dikirim ke server
     sehingga middleware tidak bisa memprosesnya. `RecoveryCatcher` di root
     layout menangani kasus ini di peramban, lalu memuat ulang penuh ke
     `/atur-ulang-sandi`. Wajib muat ulang penuh (`window.location.replace`),
     bukan navigasi RSC: percobaan memakai `router.replace` membuat halaman
     kosong karena permintaan RSC berjalan sebelum cookie sesi tersimpan.
140. **`redirectTo` diabaikan bila Redirect URLs belum didaftarkan.** Saat ini
     Supabase selalu mengembalikan tautan ke Site URL. Alur tetap berfungsi
     karena `RecoveryCatcher` menangkap token di halaman mana pun, tetapi
     menambahkan `https://jigokubara-gumi.vercel.app/**` dan
     `http://localhost:3000/**` di Redirect URLs membuat pengguna langsung
     mendarat di halaman yang dituju.
141. **Redirect URLs sudah didaftarkan.** Empat entri terpasang di Supabase
     (`/auth/callback`, `/auth/confirm`, `/**` produksi, `/**` localhost).
     Diuji ke endpoint `verify`: tujuan yang terdaftar diterima, sedangkan
     domain asing jatuh ke Site URL (aman, tidak mengalihkan ke penyerang).
     Catatan: `admin/generate_link` **tidak** memakai `options.redirectTo`;
     redirect hanya berpengaruh pada tautan email asli. Untuk menguji alur,
     set `redirect_to` pada URL `verify` dari `action_link`.
142. **`RecoveryGate` mencegah halaman kosong.** Karena token ada di fragmen,
     permintaan pertama server ke `/atur-ulang-sandi` selalu tanpa sesi.
     Halaman menampilkan status "menyiapkan" selama `RecoveryCatcher` bekerja,
     lalu memuat ulang. Bila tidak ada token sama sekali, pengguna langsung
     diarahkan ke `/lupa-sandi`. Tanpa gerbang ini halaman sempat kosong dan
     pengguna dialihkan keluar sebelum sesi tersimpan.
143. **Fungsi Vercel dipatok ke `hnd1` (Tokyo), sama dengan region Supabase
     `ap-northeast-1`.** Percobaan pertama memakai `sin1` (Singapore) karena
     region database tidak bisa dibaca dari luar; ternyata proyek Supabase ada
     di Tokyo. Biaya satu query turun dari 91–156 ms (sin1) menjadi 21–37 ms
     (hnd1), dan halaman turun dari 3,4–6,3 detik menjadi 354–514 ms.
     **Aturan umum: samakan region fungsi dengan region database.** Kode
     Vercel untuk region AWS yang sama bisa berbeda (`ap-northeast-1` →
     `hnd1`), jadi jangan menyimpulkan dari nama region Supabase saja.
144. **Biaya per kueri Supabase ditentukan jarak, bukan beban database.**
     Terukur dari endpoint `auth/v1/health` yang tidak menyentuh database:
     nilainya sama dengan query biasa. Lima kueri paralel memakan waktu sama
     dengan satu kueri. Konsekuensinya jumlah perjalanan pulang-pergi harus
     ditekan, bukan ukuran query.
145. **Izin dibaca lewat satu kueri bertingkat.** Oyabun memegang seluruh izin
     di tabel `rank_permissions` (lihat seed), sehingga cabang khusus "Oyabun
     ambil semua izin" tidak lagi diperlukan. Jaring pengaman tetap ada: bila
     daftar izin Oyabun kosong, satu kueri tambahan mengambil seluruh izin.
     Hak akses ketiga peran diverifikasi ulang di produksi setelah perubahan.
146. **Middleware hanya membaca status profil di rute masuk/daftar/beranda.**
     Pada halaman internal, status sudah diperiksa `requireActiveMember()` di
     layout, jadi kueri tambahan di middleware hanya membuang satu perjalanan
     database per navigasi. Akibat samping: pengguna nonaktif yang membuka rute
     tak dikenal kini melihat 404, bukan dialihkan ke `/pending`.

## Fase 13 - Stok dalam Pcs (keputusan)

147. **Pcs adalah satuan stok tunggal.** Migrasi `0032` menjadikan seluruh
     jumlah (stok, order, setoran, crafting) tersimpan dalam pcs. `items.unit`
     kini hanya satuan **harga**: `paket` berarti harga per paket, `pcs` per
     pcs, `clip` per clip. `pack_size` (dari `pack_contents`) menentukan berapa
     pcs per satuan harga. Alasannya: anggota menulis bahan resep dalam pcs
     (mis. 420 Kaca) sementara stok ditampilkan dalam paket, sehingga resep
     tampak "bahan kurang" padahal stoknya cukup.
148. **Nilai uang proporsional, bukan harga per pcs.** Harga tetap disimpan
     per satuan (`items.sell_price`, `deposit_price`, `price_snapshot`,
     `unit_price`) agar sama dengan daftar harga organisasi. Nilai dihitung
     `harga × jumlah_pcs / pack_size`, dibulatkan 2 desimal. Contoh: 250 pcs
     dari paket isi 100 = 2,5 × harga paket. Pecahan paket diizinkan; tidak ada
     validasi kelipatan karena stok memang dicatat per pcs.
149. **Konversi data lama hanya sekali.** `0032` mengalikan jumlah pada
     `stock_movements`, `order_items`, `deposits`, `deposit_rules.target_quantity`,
     dan `items.min_stock` dengan isi paket; harga dan nilai uang tidak diubah
     sehingga total rupiah dan pendapatan tetap. Penanda
     `organization_settings.stock_unit_pcs_v1` mencegah konversi ganda saat
     migrasi dijalankan ulang. Trigger insert-only pada `stock_movements` dan
     `deposits` dibuka sementara hanya di dalam migrasi lalu ditutup lagi.
150. **Bahan resep crafting tidak dikonversi.** Angka bahan pada resep yang ada
     memang sudah ditulis dalam pcs (mis. 135 Alumunium, 420 Kaca), jadi
     dibiarkan apa adanya. Bila suatu resep dulu dimaksudkan dalam paket,
     Waka perlu mengalikannya sendiri lewat dialog resep.
151. **Paket setoran dipecah memakai isi paket.** `verify_deposit` menghitung
     `komponen × (jumlah_pcs / pack_size)`. Paketan Tambang ber-`pack_size` 1
     sehingga perilakunya tidak berubah: 1 setoran = 21 Emas + 42 Besi +
     56 Tembaga.

## Fase 14 - Paket Withdraw (keputusan)

152. **Paket punya `bundle_kind`.** Kolom `items.bundle_kind` membedakan
     `deposit` (Paketan Tambang: stok masuk komponen saat setoran
     diverifikasi) dan `withdraw` (PAKET PYTHON, PAKET SMG MK2, FULL SET:
     stok keluar dari komponen saat order di-ACC). Sebelumnya jenis paket
     hanya bisa ditebak dari `is_sellable`.
153. **Paket withdraw tidak punya stok sendiri.** Ketersediaan dihitung
     `min(floor(stok komponen / kebutuhan per paket))` — satu paket hanya bisa
     diambil bila seluruh komponennya ada. Angka ini menggantikan
     `available_stock` paket di service, sehingga pemeriksaan stok di form
     withdraw, badge status, dan tampilan Kelola Barang otomatis benar tanpa
     perlakuan khusus.
154. **Satu baris order mewakili satu paket.** `order_items.bundle_item_id`
     menandai baris paket. Cadangan stok (`reserved_stock_of`), view
     `item_stock`, dan ACC (`decide_order`) memperluasnya menjadi kebutuhan
     komponen. Dengan begitu riwayat order tetap menampilkan "PAKET PYTHON",
     bukan tiga baris komponen, dan peninjau melihat isinya.
155. **Harga paket = jumlah harga komponen.** Dihitung dengan rumus
     proporsional (`harga × jumlah / pack_size`) lalu disimpan di
     `items.sell_price`. Sejak migrasi `0039` nilainya **selalu diturunkan**
     dari komponen: trigger `items_sync_bundle_price` dan
     `bundle_contents_sync_price` memanggil `recompute_bundle_prices()` setiap
     kali harga komponen atau isi paket berubah. Konsekuensinya harga paket
     withdraw tidak bisa diubah manual (kolomnya hanya-baca di Kelola Barang);
     bila ada komponen tanpa harga, harga paket dikosongkan agar withdraw
     ditolak dengan pesan jelas. Harga paket hanya dipakai untuk total order;
     stok tetap dihitung per komponen.
156. **Paket tidak bisa dipakai sebagai bahan crafting.** Pemilih bahan
     menyaring `is_bundle`, jadi resep tidak bisa menunjuk paket yang tidak
     punya stok fisik.
157. **Ikon amunisi diperbaiki pada migrasi `0036`.** `0029` memasang
     `ammo-da.webp` pada Peluru .44 Magnum, padahal berkas itu berisi kotak
     amunisi senapan (`.30 Carbine`) — identik byte-per-byte dengan
     `ammo-22longrifle.webp`. Akibatnya .44 Magnum tampil sebagai amunisi
     senapan dan .22 Long Rifle tidak punya ikon. `0036` mengembalikan
     .44 Magnum ke `44magnum-ammo.webp` (ikon lama, resolusi 44×41) dan
     memberi .22 Long Rifle ikon `ammo-22longrifle.webp`. Berkas `ammo-da.webp`
     dipertahankan sebagai salinan ikon .44 Magnum yang benar, sehingga
     database yang belum menjalankan `0036` tidak menampilkan gambar rusak;
     berkas itu bisa dihapus setelah semua lingkungan memakai pemetaan baru.

## Fase 15 - Ringkasan Anggota (keputusan)

158. **Anggota punya satu halaman ringkasan sendiri (`/ringkasan`).** Sebelumnya
     hasil setoran, status pembayaran, dan hutang withdraw tersebar di
     `/dashboard`, `/deposits`, `/payroll`, dan `/order`. Halaman baru
     menggabungkannya untuk anggota yang sedang login: pendapatan belum
     dibayar, sudah dibayar, jumlah setoran menunggu, total hutang withdraw,
     saldo bersih, setoran terakhir, daftar withdraw hutang, dan riwayat
     pembayaran. Semua data dibaca lewat kueri "milik sendiri".
159. **Saldo bersih hanya informasi, tidak mengurangi pembayaran.** Angka
     `pendapatan belum dibayar − hutang withdraw` ditampilkan, tetapi Payroll
     tetap membayar penuh nilai setoran dan pelunasan withdraw tetap dicatat
     terpisah. Sistem belum melakukan netting otomatis; keputusan memotong
     hutang dilakukan Waka di luar alur pembayaran.
160. **Hutang withdraw baru dihitung setelah order disetujui.** Order
     berstatus `menunggu` dengan pembayaran hutang hanya ditampilkan sebagai
     "menunggu", bukan bagian dari total hutang. Bila kolom `payment_status`
     belum ada (sebelum migrasi `0022`), totalnya nol tanpa galat.

## Fase 16 - Laporan Crafting dalam Pcs (keputusan)

161. **Satu laporan crafting = satu kali resep.** Tidak ada input jumlah
     craft maupun jumlah pcs. Jumlah bahan dan hasil resep sudah tetap dari
     resep, sehingga menambah input hanya membuka peluang laporan dikalikan
     tanpa dasar. Anggota hanya mengisi **hasil jadi** (boleh 0 bila gagal).
     `batches` selalu dikirim `1`.
162. **Hasil di atas resep tetap diterima, tetapi ditandai.** Crafting di
     dalam game bisa memberi hasil lebih banyak dari template (mis. bonus
     server). Karena itu hasil di atas `output_quantity` tidak ditolak,
     melainkan diberi keterangan "Di atas hasil resep" agar peninjau
     memeriksa. Bahan tetap dipotong sebesar satu resep.

## Fase 17 - Perbaikan Sesi & Animasi (keputusan)

161. **Berkas konvensi dipindah ke `src/proxy.ts`.** Next 16.5.1 menandai
     `middleware.ts` sebagai deprecated. Berkas diganti nama menjadi
     `src/proxy.ts` dengan ekspor `proxy()`; logika tetap di
     `updateSession` (`src/lib/supabase/middleware.ts`). Build menampilkan
     `ƒ Proxy (Middleware)` tanpa peringatan.
162. **Cookie sesi basi dianggap "belum masuk".** Setelah sesi dihapus di
     server (logout di perangkat lain, akun dibuat ulang), cookie
     `sb-*-auth-token` yang tertinggal dibalas Supabase dengan
     `AuthApiError` berkode `refresh_token_not_found`, bukan
     `AuthSessionMissingError`. Sebelumnya pengguna dilempar ke `/auth-error`
     ("gangguan sistem"). Kini `isMissingSessionError()` di
     `src/lib/supabase/session-error.ts` memetakannya sebagai tanpa sesi,
     sehingga pengguna diarahkan ke `/login`. Dipakai di proxy dan
     `getAuthPresence()`.
163. **Warna hasil `color-mix` dinormalkan sebelum dianimasikan.** Tailwind v4
     membangkitkan `text-gold/85` sebagai `color-mix(in oklab, ...)`, dan
     `getComputedStyle` mengembalikannya sebagai `oklab(...)`. Motion tidak
     bisa menganimasikan format itu sehingga animasi warna dilewati dan
     peramban mencatat peringatan. `animatableColor()` di `brand-flight.tsx`
     mengubahnya menjadi `rgb()`/`rgba()` lewat canvas.

## Fase 18 - Ringkasan Keuangan Pengelola (keputusan)

164. **Waka/Oyabun punya satu halaman utang anggota (`/ringkasan-keuangan`).**
     Sebelumnya setoran belum dibayar hanya terlihat sebagai rekap per anggota
     di `/payroll`, sedangkan hutang withdraw hanya daftar per order tanpa
     total. Halaman baru menggabungkan keduanya: kartu total, setoran belum
     dibayar per anggota, dan daftar hutang withdraw per order — masing-masing
     dengan tombol **Tandai lunas**.
165. **Sub-tab "Hutang" di Persetujuan.** Withdraw menampilkan order
     `payment_status = 'hutang'` yang sudah disetujui/selesai (hutang baru
     terjadi setelah ACC). Setoran menampilkan setoran terverifikasi yang
     belum dibayar. Keduanya memakai filter `payment` yang sama dengan
     Ringkasan Keuangan.
166. **Order hutang yang masih menunggu tetap ditampilkan, tanpa tombol.**
     Di Ringkasan Keuangan ia berlabel "Belum jadi hutang" dan tidak dihitung
     dalam total hutang, supaya angka utang hanya berisi yang sudah pasti.
167. **Pelunasan dari Ringkasan Keuangan memakai RPC yang sudah ada.**
     Setoran memakai `settle_deposit_payment` (tanpa membuat payroll), withdraw
     memakai `settle_order_payment`. Keduanya idempoten dan menolak pelunasan
     bila status belum memenuhi syarat.

## Fase 19 - Sinkronisasi Harga Paket (keputusan)

168. **Harga paket withdraw dihitung ulang otomatis.** Migrasi `0034`
     menghitungnya sekali, sehingga paket yang komponennya baru punya harga
     belakangan (mis. Peluru 9mm) tetap tanpa harga. Migrasi `0039` menambah
     `recompute_bundle_prices()` plus dua trigger:
     `items_sync_bundle_price` (harga komponen berubah) dan
     `bundle_contents_sync_price` (isi paket berubah). Paket withdraw dilewati
     di trigger agar tidak terjadi perulangan, dan harga hanya ditulis bila
     benar-benar berbeda.
169. **Harga komponen adalah satu-satunya sumber kebenaran.** Harga paket
     withdraw tidak lagi bisa diubah manual; kolomnya dinonaktifkan di dialog
     Kelola Barang dengan keterangan. Bila ada komponen tanpa harga, harga
     paket dikosongkan — bukan memakai angka lama — sehingga withdraw ditolak
     dengan pesan yang jelas.
170. **Harga Peluru 9mm ditetapkan Rp1.000 per pcs (migrasi `0040`).** Sebelumnya
     kosong sehingga PAKET SMG MK2 dan FULL SET tidak bisa di-withdraw. Migrasi
     hanya mengisi harga yang masih kosong (`sell_price is null`), jadi bila
     pengelola mengubahnya kemudian, menjalankan ulang `apply_all.sql` tidak
     menimpa harga baru. Harga setor ikut diisi mengikuti aturan seed migrasi
     `0008` (`deposit_price = sell_price`), dengan paket withdraw dikecualikan.
     Dengan harga ini PAKET SMG MK2 menjadi Rp780.000 dan FULL SET Rp1.100.000.

## Fase 20 - Kembali ke Halaman Tujuan (keputusan)

171. **Parameter `next` akhirnya dipakai.** Proxy sudah lama mengalihkan
     pengguna tanpa sesi ke `/login?next=...`, tetapi `loginAction` selalu
     mengarahkan ke `/dashboard` dan halaman masuk tidak membaca `next` sama
     sekali. Akibatnya tautan dalam menuju halaman tertentu selalu berakhir di
     dashboard, dan parameter itu hanya menumpuk di URL. Kini `next` diteruskan
     dari halaman masuk ke aksi, lalu dipakai setelah status anggota diperiksa.
172. **Query string ikut dipertahankan.** Proxy menyertakan `pathname` **dan**
     `search`, sehingga `/persetujuan?tab=withdraw&sub=hutang` kembali ke tab
     yang sama, bukan ke halaman tanpa filter.
173. **`next` divalidasi lewat satu helper.** `safeNextPath()` di
     `src/lib/redirect.ts` menolak alamat luar, path protokol-relatif
     (`//host`, `/\host`), dan karakter kontrol — mencegah *open redirect*.
     Helper yang sama dipakai halaman masuk dan `/auth/callback`; nilai yang
     ditolak jatuh ke tujuan bawaan (`/dashboard` atau `/pending`).
174. **Akun belum aktif tetap ke `/pending`.** Pemeriksaan status dijalankan
     lebih dulu, jadi `next` tidak bisa dipakai melewati gerbang persetujuan.

## Fase 21 - Bisnis antar kelompok (keputusan)

175. **Bisnis adalah barter dua arah, bukan dua transaksi terpisah.** Satu
     transaksi menyimpan barang **keluar** dan **masuk** sekaligus
     (`business_deal_items.direction`). Memisahkannya menjadi deposit + withdraw
     akan membuat cadangan stok lepas di antara dua langkah, sehingga barang
     yang sudah dijanjikan ke mitra bisa diambil order lain.
176. **Cakupan barang dipersempit ke tiga paketan + Prepare + Attachment
     (migrasi `0041`).** Awalnya seluruh kategori Barang Haram boleh dipakai,
     sehingga Rolex dan bahan mentah ikut muncul. Yang benar-benar
     dipertukarkan dengan kelompok lain hanya **Paketan Jamur, Paketan
     Singkong, Paketan Borax**, **seluruh perlengkapan Prepare**, dan
     **seluruh Attachment**. Aturannya dipusatkan di
     `business_item_allowed(uuid)` supaya RPC dan pengujian memakai definisi
     yang sama; nama dicocokkan tanpa memandang huruf besar/kecil.
177. **Cadangan bisnis masuk ke `reserved_stock_of`.** Fungsi itu sudah dipakai
     seluruh pemeriksaan ketersediaan (`create_order`, `submit_crafting`,
     `guard_stock_not_negative`), jadi menambahkan cadangan bisnis di sana
     membuat semua jalur ikut menghormatinya tanpa mengubah pemanggilnya.
     `item_stock` diperbarui dengan alasan yang sama.
178. **Nilai transaksi hanya pembanding.** `unit_price` disimpan sebagai
     snapshot **harga per pcs** (harga deposit/jual ÷ `pack_size`) saat
     transaksi dibuat. Angka ini tidak menagih apa pun dan tidak masuk treasury;
     tujuannya hanya menunjukkan apakah barter seimbang.
179. **Dua jenis pergerakan stok baru.** `business_out` dan `business_in`
     dipisahkan dari `order`/`setoran` agar riwayat stok dan audit log bisa
     membedakan penjualan internal dari barter antar kelompok.
180. **Penyetujuan memakai `orders.review`.** Tidak ada permission baru; Waka
     dan Oyabun sudah memegang izin itu, dan menambah permission berarti
     menambah migrasi rank untuk keuntungan yang kecil.
181. **Halaman tetap terbuka sebelum migrasi dijalankan.** Bila tabel
     `business_deals` belum ada (`PGRST205`), halaman menampilkan satu banner
     "Jalankan apply_all.sql" alih-alih galat mentah, mengikuti pola fallback
     kolom yang sudah dipakai fitur lain.
183. **Bisnis juga mencatat uang, bukan hanya barter (migrasi `0042`).**
     Sebagian transaksi antar kelompok adalah jual-beli. Karena itu
     `business_deals` menyimpan `money_direction`, `money_currency`, dan
     `money_amount` — satu bagian uang per transaksi, bukan daftar baris uang
     terpisah. Satu bagian sudah cukup untuk pembelian, penjualan, maupun
     penyeimbang barter, dan membuat pemeriksaan saldo tetap sederhana.
184. **Uang memakai akun brankas uang, bukan tabel baru.** Saat ACC, RPC
     menulis `treasury_transactions` berstatus `disetujui` dengan
     `reference = id transaksi bisnis`. Dengan begitu saldo Uang Putih/Merah,
     halaman `/transactions`, dan laporan keuangan otomatis ikut tanpa
     perubahan apa pun di modul treasury.
185. **Uang tidak dicadangkan.** Tidak ada reservasi saldo selama menunggu,
     berbeda dari stok barang. Alasannya: uang tidak "hilang" saat dipakai
     transaksi lain, dan saldo diperiksa dua kali — saat pengajuan dan saat
     ACC — sehingga transaksi tidak akan membuat saldo negatif.
186. **Nominal uang diperiksa sebelum dan sesudah.** Saldo kurang ditolak
     sejak pengajuan agar anggota tidak menunggu verifikasi untuk transaksi
     yang pasti gagal, lalu diperiksa ulang di ACC untuk menangkap perubahan
     saldo selama menunggu.
187. **Transaksi uang saja diperbolehkan.** Aturan "minimal satu barang atau
     uang" menggantikan "minimal satu barang" agar pembayaran tunai ke mitra
     tetap bisa dicatat.

## Fase 22 - Keterbacaan (keputusan)

182. **Tidak ada teks di bawah 11 px.** Sebelumnya ada 46 pemakaian `9px` dan
     200 pemakaian `10px` — pada layar 1080p teks itu praktis tidak terbaca dan
     memaksa anggota menzoom. Aturannya sekarang:
     - label huruf besar ber-tracking (eyebrow, kepala tabel) minimal **11 px**;
     - teks isi minimal **12 px** (`text-xs`), teks penting **14 px**.
     177 pemakaian `11px` yang bukan label huruf besar dinaikkan ke 12 px.
183. **Teks sekunder dinaikkan ke ±13:1.** `--muted-foreground` bergerak
     `#a99cc4` → `#c2b7d8` (10:1) → **`#ddd6ea`** (13:1) terhadap `--card`.
     Opasitas teks (`text-muted-foreground/50` dan sejenisnya) juga dihapus
     karena membuat huruf menyatu dengan latar. Latar kartu dinaikkan dari
     `#150b26` ke `#180e2b` dan border ke `#3d2b63` agar batas kolom terlihat.
184. **Ikon minimum 14 px.** Ikon 12 px (47 tempat) naik ke 14 px, ikon 14 px
     (107 tempat) naik ke 16 px, dan ikon menu sidebar ke 18 px. Tombol kecil
     `h-7` dinaikkan ke `h-8`; `Button` bawaan naik `h-8` → `h-9`.
185. **Tabel diberi baris belang.** `TableRow` memakai `even:bg-white/[0.025]`
     supaya mata tidak kehilangan baris saat membaca daftar panjang. Kepala
     tabel memakai 11 px huruf besar ber-tracking, sel memakai `px-3 py-3`.
186. **Kartu brankas memakai dua kotak harga, bukan tiga baris label.**
     "Harga jual / Uang Putih / Uang Merah" diganti dua kotak berdampingan
     berlabel **PUTIH** dan **MERAH**; barang deposit cukup satu baris
     "Deposit — /Pcs". Ini memotong satu baris teks per kartu dan membuat
     harga lebih cepat dibandingkan.
187. **Harga kosong ditampilkan sebagai "—", bukan "Belum ditentukan".**
     Frasa panjang berulang di setiap baris membuat tabel penuh kata yang
     sama; tanda pisah dengan `title` lebih ringkas dan tetap jelas.
188. **Aksi kepala halaman membungkus di ponsel.** `PageHeader` memberi wadah
     aksi `w-full` + `flex-wrap` di bawah `sm`, karena tombol yang meluber ke
     kanan sebelumnya terpotong di layar 390 px.
189. **Judul keadaan kosong memakai sans, bukan Cinzel.** Huruf dekoratif pada
     kalimat panjang ("Tidak ada permintaan withdraw menunggu") sulit dibaca;
     judul menu tetap Cinzel, isi keadaan kosong memakai font isi.

## Fase 21 - Withdraw Dipecah per Kategori (keputusan)

175. **Tab withdraw dipisah dua.** `/order` kini punya empat tab: Deposit,
     Withdraw/PO Prepare, Barang Disnaker & Barham, dan Riwayat. Tab
     Withdraw/PO Prepare hanya memuat kategori **Prepare** (senjata, amunisi,
     armor, paket). Tab Barang Disnaker & Barham memuat kategori **Disnaker**
     dan **Barang Haram**.
176. **Tab Disnaker/Barham hanya berisi barang yang bisa dijual.** Kategori
     tersebut saat ini `is_sellable = false` (khusus deposit), dan RPC
     `create_order` menolak barang non-sellable dengan pesan "hanya untuk
     deposit". Karena itu tab menyaring `is_sellable` dan menampilkan
     keterangan bila belum ada barang — bukan menampilkan barang yang pasti
     gagal dikirim. Untuk mengaktifkannya: tandai bisa dijual + isi harga jual.
177. **Attachment dan Alat Rampok/Heist belum punya tab.** Sesuai keputusan,
     tab PO Prepare hanya kategori Prepare, sehingga 8 barang jual dari kedua
     kategori itu belum muncul di withdraw mana pun. Penempatannya menunggu
     arahan lanjutan (contoh tampilan yang dijanjikan pengguna).
178. **Tautan lama tetap hidup.** `?tab=withdraw` diarahkan ke tab
     Withdraw/PO Prepare, `?tab=ambil` juga, dan `?tab=setor` ke Deposit.

## Fase 22 - Withdraw Prepare (keputusan)

179. **Withdraw prepare menjadi menu tersendiri (`/po`).** Mengikuti contoh
     tampilan pengguna, prepare tidak lagi berupa form baris melainkan
     **etalase kartu**: toggle Item Satuan / Paket & Bundle, filter
     ketersediaan, pencarian, pill kategori dari sub-kategori, keranjang yang
     menempel di bawah layar, dan dialog checkout.
180. **Katalog memuat seluruh barang jual kecuali Disnaker/Barang Haram.**
     Selain kategori Prepare, Attachment dan Alat Rampok/Heist ikut masuk agar
     8 barang tersebut tidak kehilangan tempat setelah tab withdraw dihapus.
     Pemilahan memakai `category_name`, bukan `is_sellable`, sehingga tab
     Disnaker di `/order` tetap memakai aturan lamanya.
181. **`/order` kini hanya Deposit, Barang Disnaker & Barham, dan Riwayat.**
     Tautan `?tab=withdraw`, `?tab=ambil`, dan `?tab=prepare` dialihkan ke
     `/po` agar penanda lama tidak menampilkan halaman kosong.
182. **Pre-order belum berarti "pesan tanpa stok".** Backend `create_order`
     tetap menolak jumlah melebihi stok, jadi filter memakai label jujur
     **Siap Ambil / Stok Habis**, bukan "Pre-Order (PO)". Pesan walau stok
     kosong memerlukan perubahan RPC dan skema terpisah.
183. **Checkout memakai aksi yang sama.** `createOrderAction` dipanggil dengan
     daftar keranjang, catatan wajib, bukti opsional, dan status pembayaran —
     alur cadangan stok, persetujuan, dan audit tidak berubah.
184. **Nama menu menjadi "Withdraw Prepare".** Istilah "Katalog PO" diganti
     karena halaman ini memang jalur withdraw prepare, bukan pemesanan tanpa
     stok. Label menu, judul halaman, metadata, dan dokumen ikut disesuaikan.
185. **Urutan kartu ditentukan per kategori.** Senjata → Vest/Armor → Peluru →
     Paket → Attachment → Alat Rampok/Heist, lalu nama barang di dalam
     kategorinya. Alat heist sengaja paling belakang karena paling jarang
     diambil. Kategori lain yang tidak terdaftar diletakkan setelah daftar.
186. **Tombol "Tambah ke Keranjang" memakai aksen emas.** Sebelumnya berlatar
     `secondary` dengan teks biasa sehingga menyatu dengan kartu. Kini bergaris
     dan berlatar emas tipis agar terbaca sebagai tombol aksi.
187. **Kartu terpilih harus berlatar solid.** `bg-gold/[0.07]` dan `bg-card`
     sama-sama menulis `background-color`, sehingga kelas emas transparan
     menimpa latar kartu. Akibatnya pola seigaiha di `body` menembus kartu dan
     kolom jumlah yang semula `bg-secondary` ikut menyatu. Kartu terpilih kini
     memakai `color-mix(in oklab, var(--card), var(--gold) 10%)` (dengan
     fallback `var(--card)`), dan kolom jumlah menjadi sumur `bg-background`
     bergaris emas dengan angka lebih besar.

## Fase 23 - Preorder Senjata (keputusan)

188. **Preorder = pesan tanpa stok, tanpa mencadangkan stok.** Baris preorder
     dilewati pada pemeriksaan stok `create_order` dan tidak dihitung
     `reserved_stock_of` maupun view `item_stock`. Barang yang sama tetap bisa
     diambil orang lain lewat withdraw biasa; preorder bukan klaim stok.
189. **Stok dipotong saat ACC, bukan saat dipesan.** `decide_order` memeriksa
     ketersediaan baris preorder sebelum menyetujui. Bila belum cukup, ACC
     dibatalkan dengan pesan "Stok … belum cukup untuk preorder" sehingga stok
     tidak pernah negatif. Setelah Restock, Waka menyetujui lagi.
190. **Penanda per baris.** `order_items.is_preorder` dipakai agar satu order
     boleh memuat campuran baris biasa dan preorder; `orders.is_preorder`
     menandai order untuk tampilan dan daftar PO.
191. **Daftar PO dibuka untuk semua anggota lewat view terbatas.**
     `preorder_overview` (`security_invoker = false`) hanya memuat pemesan,
     status, catatan, dan isi pesanan, dengan syarat `is_active_member()`.
     Order biasa tidak ikut terbuka, jadi RLS `orders_select_own` tetap utuh.
192. **Paket tidak bisa dipreorder.** Isi paket bergantung komponen, sehingga
     "pesan walau kosong" tidak punya arti yang jelas; `create_order` menolak
     preorder untuk `bundle_kind = 'withdraw'`.

## Fase 23 - Mata uang $KK (keputusan)

193. **Semua harga ditulis dengan awalan `$KK`.** Uang in-game Kotakita
     disebut "dolar KK", tetapi antarmuka hanya menulis `$`, sehingga anggota
     ragu apakah angka itu dolar biasa atau uang KK. Sekarang setiap harga
     tampil sebagai `$KK490.000`.
194. **Satu sumber definisi.** `src/lib/currency.ts` menyimpan
     `CURRENCY_PREFIX`, `formatCurrency`, dan `formatCurrencyAmount`. Komponen
     `Money` memakai helper itu, jadi seluruh halaman ikut tanpa perlu
     menyentuh puluhan pemanggil.
195. **Pesan kesalahan saldo ikut memakai helper.** Dua tempat sebelumnya
     menempel `$` manual (`transaction-dialog`, `withdrawal-dialog`), sehingga
     akan tertinggal saat awalan berubah. Keduanya kini memakai
     `formatCurrency`.
196. **Ekspor CSV tetap angka mentah.** Kolom harga di CSV tidak memakai
     `$KK` karena berkas itu untuk diolah (Excel/Sheets); format mata uang
     pada sel akan mengubah tipe datanya.

## Fase 24 - Ikon Attachment (keputusan)

197. **Empat ikon Attachment dipasang lewat migrasi `0044`, bukan ditanam di
     kode.** Berkas `extended_pistol.webp`, `extended_smg.webp`,
     `at_suppressor.webp`, dan `compensator.webp` sudah ada di
     `public/images/item-inventory` sejak commit `af5dc2d`, tetapi tidak
     dirujuk migrasi mana pun sehingga `image_path` keempat barang tetap
     `null` dan antarmuka menampilkan ikon kategori kunci pas. Pemetaan
     disimpan di migrasi (pola yang sama dengan `0017`/`0029`) agar database
     baru ikut benar tanpa langkah manual.
198. **Migrasi `0043` sempat menghapus cadangan stok Bisnis, diperbaiki di
     `0045`.** Saat membuat ulang view `item_stock` untuk mengecualikan
     preorder, cabang `business_deal_items` yang berstatus `menunggu` ikut
     terbuang. Akibatnya `available_stock` tidak lagi memperhitungkan barang
     keluar yang sudah dijanjikan ke mitra, sehingga stok bisa dijanjikan dua
     kali. `0045` mengembalikan cabang itu sambil mempertahankan aturan
     preorder. Uji regresi ditambahkan ("barang keluar dicadangkan selama
     menunggu") agar kejadian serupa tertangkap.

## Fase 25 - Keterbacaan etalase Withdraw Prepare (keputusan)

199. **Etalase `/po` tertinggal dari pass keterbacaan.** Halaman ini masih
     memakai teks 9–10 px (label HARGA 9 px, badge PO 9 px, tombol
     Putih/Merah 10 px, penghitung filter 10 px) padahal aturan proyek
     minimal 11 px. Semuanya dinaikkan ke 11 px, dan badge PO di dialog
     checkout ikut naik dari 9 px.
200. **Kartu barang disamakan dengan kartu Brankas.** Sebelumnya memakai
     `bg-card` + `border-border`, sehingga menyatu dengan pola seigaiha di
     body dan tepinya tidak terlihat. Sekarang memakai
     `border-border/70 bg-background/30` seperti `/brankas`. Kartu terpilih
     tetap memakai latar campuran emas yang solid.
201. **Tombol "Tambah ke Keranjang" jadi outline emas, bukan kuning solid.**
     Percobaan pertama memakai tombol emas solid; hasilnya enam tombol kuning
     sekaligus mendominasi layar dan harga justru tenggelam. Sekarang tombol
     memakai `border-gold/50 bg-gold/10 text-gold` dengan teks tebal, sehingga
     hierarki tetap: hanya **Checkout Permintaan** yang solid.
202. **Tombol nonaktif tidak lagi pudar.** `disabled:opacity-60` membuat teks
     pada barang tanpa harga nyaris tak terbaca. Diganti `opacity-100` dengan
     warna `disabled:bg-secondary/60 disabled:text-muted-foreground`, jadi
     tombol tetap jelas bahwa ia mati.
203. **Pesan barang tanpa harga dipersingkat** menjadi "Harga belum diisi di
     Kelola Barang." — satu baris, tanpa mengulang penjelasan preorder.

## Fase 26 - Pemasukan Withdraw Otomatis (keputusan)

204. **Saldo bertambah saat pembayaran selesai, bukan saat barang diserahkan.**
     Keputusan pengguna: order **lunas** dicatat sebagai pemasukan saat ACC,
     sedangkan order **hutang** baru dicatat ketika Waka menekan **Tandai
     lunas**. Dengan begitu saldo hanya berisi uang yang benar-benar diterima.
205. **Dicatat lewat trigger, bukan di dalam RPC.** `record_order_income()`
     menempel pada `orders` (`after insert or update of status, payment_status`),
     sehingga ACC (`decide_order`) dan pelunasan (`settle_order_payment`) sama-
     sama tercatat tanpa menduplikasi badan fungsi. Preorder yang disetujui juga
     ikut tercatat.
206. **Satu order maksimal satu baris per akun.** `total_bersih` → Uang Putih,
     `total_kotor` → Uang Merah. Indeks unik `(order_id, account_id)` menjaga
     ACC berulang, perubahan status ke `selesai`, atau klik "Tandai lunas" dua
     kali tidak menggandakan saldo.
207. **Kolom `treasury_transactions.order_id` tanpa FK**, mengikuti pola
     `created_by`: riwayat keuangan harus tetap utuh bila order dibersihkan.
     Kolom ini juga dipakai UI untuk memberi badge **Otomatis**.
208. **Withdraw lama tidak diisi ulang.** Pengguna memilih mulai dari withdraw
     berikutnya, sehingga saldo lama tidak berubah. Konsekuensinya Waka tidak
     boleh mencatat pemasukan withdraw yang sama lewat Catat Transaksi lagi.
209. **Transaksi otomatis tetap immutable.** Trigger proteksi lama berlaku, jadi
     koreksi dilakukan dengan transaksi baru, bukan dengan mengubah nominal.

## Fase 27 - Favicon (keputusan)

210. **`favicon.ico` ternyata masih logo "N" bawaan Next.js.** `icon.png` dan
     `apple-icon.png` sudah memakai lambang Jigokubara-Gumi, tetapi Chromium
     hanya meminta `/favicon.ico` untuk ikon tab, sehingga yang terlihat adalah
     huruf "N" hitam. Berkas itu diganti dengan lambang yang sama.
211. **Favicon dibuat khusus, bukan sekadar menyalin `icon.png`.** Gambar penuh
     (topeng oni, dua wajah, bunga) tidak terbaca pada 16 px. Karena itu
     favicon memakai **potongan tengah 62%** (wajah) di dalam lingkaran dengan
     cincin emas `#E0BC47` dan latar `#0B0614`; sudut kotak membulat 16%
     mengikuti gaya kartu aplikasi.
212. **Tiga ukuran, format BMP 32-bit.** Berkas berisi 16/32/48 px agar tajam di
     tab, bookmark, dan taskbar. Tiap ukuran dirender 8x lebih besar lalu
     diperkecil dengan Lanczos supaya tepinya halus.
213. **Tidak ada skrip pembuat favicon yang disimpan.** `sharp` hanya dependency
     transitif Next.js, bukan dependency langsung, sehingga skrip permanen akan
     rapuh bila Next.js mengganti versinya. Favicon dibuat sekali dan hasilnya
     di-commit sebagai berkas biner; bila perlu diubah, prosesnya diulang
     manual.

## Fase 28 - Berat halaman (keputusan)

214. **Penyebab utama bukan kode, melainkan satu berkas gambar 1.295 KB.**
     Pengukuran jaringan menunjukkan `jigokubara-logo.png` dimuat di **setiap**
     halaman — termasuk dasbor yang tidak memakainya — dan menyumbang sekitar
     90% dari total unduhan. Berkas itu kini WebP 192 KB (85% lebih kecil).
215. **Preload lambang menunjuk alamat yang salah.** `BrandFlight` memanaskan
     cache dengan `new Image()` ke berkas mentah, sementara lapisan animasi
     memakai `next/image` (URL optimizer). Jadi preload itu tidak pernah
     berguna, tetapi tetap mengunduh gambar penuh di semua rute. Sekarang ia
     hanya berjalan di rute yang memang memulai penerbangan, dan gambarnya
     memakai `unoptimized` agar URL-nya sama dengan preload.
216. **`unoptimized` dipakai agar hanya ada satu URL.** Tanpa itu, `/login`
     mengunduh gambar dua kali: berkas mentah (192 KB) plus hasil optimizer
     (117 KB). Berkasnya sudah WebP terkompresi, jadi optimizer hanya menambah
     permintaan.
217. **`jigokubara-mark.png` (281 KB) hanya tampil 44 px.** Diganti WebP
     160 px sebesar 14 KB. `logo.tsx` memakai berkas baru sebagai bawaan.
218. **Kualitas WebP lambang dipertahankan di q82.** Percobaan q68 hanya
     menghemat 32 KB tetapi menurunkan ketajaman garis ilustrasi, sementara
     lambang tampil besar di beranda. Penghematan besar sudah didapat dari
     konversi format, bukan dari menurunkan kualitas.
219. **TTFB yang tampak lambat ternyata jaringan penguji, bukan query.**
     Pengukuran berulang pada halaman yang sama memberi 0,5–7 detik secara
     acak, sehingga tidak ada indikasi query server yang lambat. Catatan ini
     disimpan agar pengukuran berikutnya tidak salah menyimpulkan.

## Fase 29 - Rekap Hutang per Anggota (keputusan)

220. **Daftar hutang ditempatkan di Ringkasan Keuangan, bukan menu baru.**
     Halaman itu sudah menjadi tempat Waka/Oyabun melihat utang dua arah dan
     sudah dijaga `orders.review`/`deposits.review`. Menu baru hanya akan
     menambah halaman yang tumpang tindih.
221. **Satu baris per anggota memuat tiga angka.** "Kantor belum bayar"
     (setoran terverifikasi yang belum dibayar), "Hutang withdraw" (order
     disetujui/selesai berstatus hutang), dan "Selisih" — positif berarti
     kantor berutang, negatif berarti anggota berutang. Angka ini hanya
     informasi; pelunasan tetap lewat tombol masing-masing bagian.
222. **Hutang dihitung dari Uang Putih + Uang Merah.** Sebelumnya
     `listWithdrawDebts` hanya menjumlah `total_bersih`, sehingga order hutang
     yang seluruhnya Uang Merah tampil Rp0 padahal barangnya sudah diserahkan.
     Perhitungan dipindah ke `src/lib/debt.ts` agar bisa diuji tanpa database.
223. **Hutang withdraw dikelompokkan per anggota**, bukan lagi daftar datar.
     Nilai yang masih menunggu ACC ditampilkan terpisah agar tidak tertukar
     dengan hutang yang sudah terjadi.
224. **Pencarian dan urutan disimpan di URL** (`?q=`, `?urut=`), memakai
     `FilterForm` yang sudah ada, sehingga keadaan halaman bisa dibagikan dan
     tombol kembali browser tetap bekerja.

## Fase 30 - Kontras kartu Withdraw Prepare (keputusan)

225. **Kartu etalase kembali memakai latar solid `surface-panel`.** Keputusan
     #200 mengganti `bg-card` menjadi `bg-background/30` agar tidak menyatu
     dengan pola seigaiha, tetapi latar 30% justru membuat pola body tetap
     terlihat menembus kartu — persoalannya bertukar, bukan hilang. Sekarang
     kartu memakai `surface-panel` (gradien pekat `--secondary` → `--card`
     dengan garis emas tipis) seperti kartu halaman lain, sehingga kartu dan
     halaman benar-benar terpisah.
226. **Kartu terpilih memakai gradien emas, bukan campuran datar.** Bila kartu
     biasa sudah pekat, `color-mix(card, gold 10%)` nyaris tak terlihat
     bedanya. Kartu terpilih kini memakai gradien `--secondary` + 18% emas ke
     `--card` + 9% emas, ditambah `ring-gold/25`, sehingga tetap jelas lebih
     terang tanpa membuat enam kartu menyala sekaligus.
227. **Opacity pada kartu nonaktif dihapus.** `opacity-80` membuat seluruh isi
     kartu (termasuk teks harga) ikut pudar dan menyatu dengan latar. Status
     habis kini hanya ditandai badge **Stok habis** dan warna tombol.
228. **Toolbar ikut dibuat solid.** Kontrol segmen memakai `bg-secondary` penuh
     dan pill kategori/ketersediaan memakai `bg-card` dengan pill aktif
     `color-mix(card, gold 18%)`. Sebelumnya `bg-gold/12` di atas latar gelap
     membuat pilihan aktif nyaris tak berbeda dari yang tidak aktif.

## Fase 31 - Reset data siap pakai (keputusan)

229. **Reset memakai satu skrip SQL, bukan hapus manual di dashboard.** Tabel
     riwayat (`stock_movements`, `treasury_transactions`, `deposits`,
     `activity_logs`) dilindungi trigger yang menolak DELETE/TRUNCATE, dan
     beberapa tabel berelasi `on delete restrict` ke `profiles`. Skrip
     `supabase/reset_data.sql` membuka kunci sementara sebagai pemilik tabel,
     mengosongkan semuanya dalam satu transaksi, lalu memasang kuncinya
     kembali.
230. **Master data dipertahankan.** Katalog barang & harga, paket/bundle, resep
     crafting, aturan setoran wajib, jabatan & permission, akun brankas uang,
     dan pengaturan organisasi adalah konfigurasi yang sudah disiapkan; yang
     dihapus hanya data transaksi/riwayat dan akun. Rujukan pelaku
     (`created_by`/`updated_by` pada resep dan aturan setoran) di-null-kan
     karena kolomnya UUID biasa tanpa foreign key.
231. **Akun `auth.users` ikut dihapus.** Profil ikut lewat `on delete cascade`.
     Setelah reset, daftar lewat `/register` lalu jalankan
     `bootstrap_oyabun.sql` untuk akun Oyabun.
232. **Stok dan saldo kembali 0 secara otomatis.** Stok dihitung dari
     `stock_movements` dan saldo dari `treasury_transactions`, sehingga
     mengosongkan keduanya sudah cukup tanpa mengubah kolom ringkasan.
233. **Berkas Storage dibersihkan lewat Storage API.** Bucket `bukti` dan
     `arsip` menyimpan berkas di luar tabel; menghapus baris `storage.objects`
     saja akan meninggalkan berkas yatim. Berkas uji (4 berkas di `bukti`)
     dihapus memakai service role.
234. **Uji reset ditambahkan ke `scripts/db-test.mjs`.** Menjalankan skrip pada
     database uji berisi data, lalu memastikan data transaksi 0, master data
     utuh, stok/saldo 0, trigger append-only aktif kembali, dan skrip
     idempoten saat dijalankan dua kali.

## Fase 32 - Animasi item muncul bergiliran (keputusan)

235. **Animasi hanya memakai CSS keyframes, bukan `motion`.** `motion` sudah
     dipakai untuk penerbangan lambang, tetapi untuk daftar item ia akan
     menambah komponen client dan JavaScript di setiap halaman. Satu
     `@keyframes stagger-in` (opacity + translateY) cukup, dikerjakan
     compositor, dan halaman tetap Server Component — tidak ada beban JS baru.
236. **Jeda 30 ms per item, dibatasi 10 item pertama.** Item setelah indeks 10
     muncul bersamaan. Tanpa batas, 24 kartu di `/brankas` membuat kartu
     terakhir menunggu ~690 ms dan halaman terasa lambat. Batas ini membuat
     seluruh daftar selesai di bawah ~0,7 detik.
237. **Jeda lewat variabel CSS `--stagger-delay`, bukan `animation-delay`
     inline.** Nilainya dihitung `staggerStyle(index)` di `src/lib/stagger.ts`.
     Variabel membuat aturan keyframes dan durasi tetap di CSS, sehingga
     perubahan gaya cukup di satu tempat.
238. **`prefers-reduced-motion` tetap mematikan animasi.** `.stagger-item`
     ikut daftar `animation: none !important` seperti animasi halaman lain.
239. **Diterapkan ke daftar item di `/brankas`, `/po`, `/kelola` (kategori &
     kartu mobile), `/crafting` (resep), `/archives`, `/announcements`.**
     Tabel (baris) tidak dianimasikan karena baris tabel yang bergeser dan
     memudar menyulitkan pembacaan; daftar yang isinya banyak berupa kartu.

## Fase 33 - Dialog setoran, notif Persetujuan, bukti setoran (keputusan)

240. **Dropdown pilihan barang & periode di dialog atur setoran memakai
     `position="popper"`.** Mode bawaan `item-aligned` menempatkan daftar
     pilihan menimpa label dan kotak pemicunya sendiri sehingga terlihat
     bertumpuk; dengan popper daftar muncul di bawah kotak (diuji: listbox
     top 8 px di bawah trigger).
241. **Notifikasi Persetujuan dihitung di server lewat
     `getPendingApprovalCounts` (`src/services/approvals.ts`).** Hanya
     kategori yang boleh ditinjau akun yang dihitung: `orders.review` mencakup
     withdraw, crafting, dan bisnis; `deposits.review` mencakup setoran. Badge
     total tampil di menu sidebar (dibatasi `99+`) dan angka per tab tampil di
     halaman `/persetujuan`, sehingga angkanya sama dengan isi antrean.
242. **Bukti gambar Setoran Wajib memakai unggahan yang sama dengan
     Deposit/Withdraw.** Helper `src/lib/proof-upload.ts` dipakai bersama oleh
     dialog Deposit/Withdraw dan dialog Lapor Setoran. `submit_deposit` pada
     migrasi `0047` menerima `p_proof_path` opsional dengan validasi folder
     pengunggah; aksi server punya fallback ke RPC 4 argumen bila database
     belum menjalankan `0047`. Riwayat `/deposits` menampilkan pratinjau bukti,
     dan `scripts/db-test.mjs` menguji simpan bukti serta penolakan folder
     orang lain.

## Fase 34 - Bukti crafting, tempel gambar Ctrl+V, urutan bahan (keputusan)

243. **Laporan crafting menerima bukti gambar opsional (migrasi `0048`).**
     Kolom `crafting_requests.proof_path` menyimpan path di bucket privat
     `bukti`; `submit_crafting` menerima parameter kelima `p_proof_path`
     (default null) dan menolak path di luar folder pengunggah, sama seperti
     deposit. Aksi server mencoba RPC 5 argumen, lalu 4 argumen, lalu
     3 argumen bila migrasi belum dijalankan. Bukti tampil di riwayat
     `/crafting` dan antrean `/persetujuan` lewat `ProofPreview`.
244. **Semua input gambar memakai `ProofInput` atau `usePasteImage`.** Menempel
     gambar dengan Ctrl+V mengisi kolom bukti/berkas yang sedang aktif. Satu
     pendengar `paste` di level dokumen (`src/components/ui/proof-input.tsx`)
     memilih sasaran: elemen yang difokuskan, lalu input di dialog terbuka,
     lalu input tersedia pertama. Dialog unggah arsip memakai
     `usePasteImage(open, ...)` selama dialog terbuka. Gambar dari clipboard
     tanpa ekstensi diberi nama `tempel-<waktu>.png/jpg/webp` agar path Storage
     valid.
245. **Urutan bahan resep disimpan di `crafting_recipe_ingredients.order_index`
     (migrasi `0049`).** `save_crafting_recipe` mengisi `order_index` dari
     posisi array JSON yang dikirim klien; `listCraftingRecipes` mengurutkan
     bahan berdasarkan kolom itu dan kembali ke urutan alfabetis bila kolom
     belum ada (error `42703`). Dialog resep menyediakan pegangan drag
     (HTML5 drag-and-drop, juga berfungsi di layar sentuh) serta tombol naik/
     turun sebagai alternatif papan ketik.

## Fase 35 - Setoran ditolak tidak dihitung sudah dibayar (keputusan)

246. **`earnings_overview.paid_amount` mengecualikan setoran berstatus
     `ditolak` (migrasi `0050`).** Sebelumnya kondisi hanya memeriksa
     `payroll_id is not null or payment_status = 'lunas'` tanpa melihat status
     verifikasi, sehingga setoran yang dikirim sebagai lunas lalu ditolak tetap
     masuk kartu "Sudah dibayar". Kini `paid_amount` hanya menjumlahkan setoran
     yang bukan `ditolak` dan berstatus lunas/ber-payroll. Setoran lunas yang
     masih `menunggu` verifikasi tetap dihitung sudah dibayar (uang sudah
     diterima saat serah terima) dan otomatis keluar dari hitungan bila
     ditolak. Status `payment_status` baris yang ditolak sengaja tidak diubah
     agar trigger `protect_deposit` tetap utuh; pengecualian dilakukan di view.
     `scripts/db-test.mjs` menguji tiga keadaan: lunas menunggu, lunas ditolak,
     dan setoran ditolak tidak menambah belum dibayar/menunggu.

## Fase 36 - Pembayaran setoran otomatis mengurangi saldo brankas (keputusan)

247. **Pembayaran setoran dicatat otomatis sebagai pengeluaran brankas
     (migrasi `0051`).** Trigger `deposits_record_payment` (after insert/update
     `status`, `payment_status`, `payroll_id`) memanggil
     `record_deposit_payment()`. Setoran berstatus `diverifikasi` yang sudah
     dibayar (`payment_status = 'lunas'` atau punya `payroll_id`) menulis satu
     `treasury_transactions` bertipe `keluar`, status `disetujui`, nominal
     `deposits.value`, dengan kolom baru `deposit_id` (tanpa FK, seperti
     `order_id`). Karena menempel di tabel, semua jalur pelunasan ikut
     tercatat: verifikasi setoran yang dikirim lunas, `settle_deposit_payment`
     ("Tandai lunas"), dan `pay_payroll` (satu baris per setoran).
248. **Akun mengikuti `items.currency`.** Barang `kotor` (Barang Haram) dibayar
     dari Uang Merah, barang `bersih` dari Uang Putih — sama dengan pemetaan
     harga jual di order. Setoran `menunggu`/`ditolak` tidak pernah mengurangi
     saldo. Indeks unik parsial `(deposit_id)` mencegah pencatatan ganda saat
     verifikasi/pelunasan diulang.
249. **Saldo tidak dicek saat mencatat.** Verifikasi setoran tidak boleh gagal
     hanya karena brankas sedang kosong; bila saldo kurang, buku besar
     menampilkan saldo negatif. Setoran lama yang sudah diverifikasi dan lunas
     tidak diisi ulang (mulai dari pelunasan berikutnya) agar tidak dobel
     dengan pengeluaran manual yang sudah dicatat pengguna.

## Fase 37 - Popup pengumuman saat masuk web (keputusan)

250. **Pengumuman punya tanda `is_popup` (migrasi `0052`).** Pengelola
     (`announcements.manage`) menyalakan toggle **Popup saat masuk web** di
     dialog pengumuman; pengumuman bertanda itu tampil sebagai dialog di
     dashboard saat anggota membuka aplikasi. Pengumuman tersemat yang sudah
     ada sebelum migrasi di-backfill menjadi popup sekali (ditandai kunci
     `announcement_popup_v1` di `organization_settings` agar tidak terulang
     saat `apply_all.sql` dijalankan ulang).
251. **Sekali per sesi browser per pengumuman.** Id + `updated_at` pengumuman
     yang sudah ditutup disimpan di `sessionStorage` (`jkg-announcement-popup-seen`).
     Menutup tab lalu membuka tab baru menampilkannya lagi; bila pengelola
     mengubah isi pengumuman (`updated_at` berubah), popup muncul lagi.
     Beberapa pengumuman popup ditampilkan satu per satu dengan tombol
     **Berikutnya** → **Mengerti**, plus tautan **Semua pengumuman**.
252. **Popup dipasang di `DashboardShell`**, menerima daftar dari
     `listPopupAnnouncements()` di layout dashboard. `listAnnouncements`
     memakai fallback kolom tanpa `is_popup` bila migrasi `0052` belum
     dijalankan; `saveAnnouncementAction` mencoba RPC 5 argumen lalu 4
     argumen. Tanpa migrasi, popup tidak tampil tetapi halaman pengumuman
     tetap normal.

## Fase 38 - Profil Saya, pemberitahuan anggota, cek migrasi, CI (keputusan)

253. **`/profil` untuk semua anggota aktif.** Sengaja tidak punya item menu
     sendiri di sidebar; dibuka dengan mengeklik kartu akun di footer sidebar
     (atau avatar di header ponsel). Isinya hanya data akun (baca saja) dan
     **ganti kata sandi**: memverifikasi kata sandi saat ini lewat
     `signInWithPassword` lalu `updateUser` (rate limit 5 kali/10 menit).
257. **Nama IC dan username terkunci (migrasi `0054`).** Awalnya `/profil`
     punya form ubah nama IC/username (`update_my_profile`), tetapi pengguna
     memutuskan identitas tidak boleh diubah sendiri agar anggota mudah
     dikenali. RPC `update_my_profile` dihapus dan trigger
     `protect_profile_privileges` diperketat: perubahan `ic_name`/`username`
     lewat UPDATE langsung ditolak dengan aturan yang sama seperti status dan
     jabatan (hanya Oyabun untuk akun lain, service role, atau admin SQL).
     `scripts/db-test.mjs` menguji RPC sudah tidak ada, anggota ditolak saat
     UPDATE, dan Oyabun masih bisa mengoreksi akun lain.
254. **Pemberitahuan anggota tanpa tabel baru.** `listMyNotifications`
     (`src/services/notifications.ts`) membaca keputusan atas order, crafting,
     setoran, dan bisnis milik anggota lalu membandingkan waktunya dengan
     `profiles.notifications_seen_at`. Angka belum dibaca tampil sebagai badge
     emas di menu Ringkasan Saya; kartu **Pemberitahuan** di `/ringkasan` punya
     tombol **Tandai sudah dibaca** (`mark_notifications_seen`). Bila kolom
     `notifications_seen_at` belum ada (migrasi `0053` belum jalan), badge
     dimatikan (`unread = 0`) agar tidak ada angka yang tidak bisa dihapus.
255. **`npm run check:migrations`** (`scripts/check-migrations.mjs`) memeriksa
     kolom/tabel penanda untuk migrasi setelah `0024` lewat REST API dengan
     service role key dari `.env.local`, lalu keluar kode 1 sambil
     mencantumkan file yang belum dijalankan.
256. **CI GitHub Actions** (`.github/workflows/ci.yml`): Node 22, `npm ci`,
     `typecheck`, `lint`, `npm test` (termasuk PGlite + seluruh migrasi), dan
     `build` dengan env dummy. `docs/TEST_ACCOUNTS.md` ditulis ulang karena akun
     uji lama sudah dihapus.

## Fase 39 - Tren bulanan & kepatuhan setoran (keputusan)

258. **Grafik tren dirender di server tanpa pustaka.** `BarPairChart`
     (`src/components/insights/bar-pair-chart.tsx`) memakai `div` dengan tinggi
     persentase; helper bulanan `src/lib/trend.ts` (`monthBuckets`,
     `jakartaMonthKey`, `compactAmount`) memakai kalender Jakarta (UTC+7) dan
     diuji tanpa database di `scripts/trend-test.mjs` (`npm run test:trend`).
     Query agregasi ada di `src/services/insights.ts`: `getTreasuryTrend`
     (masuk/setoran vs keluar/penarikan berstatus disetujui) dan
     `getActivityTrend` (jumlah setoran diverifikasi vs withdraw
     disetujui/selesai, berdasarkan `created_at`).
259. **Penempatan grafik.** Keduanya di `/ringkasan-keuangan` (halaman
     peninjau). Arus kas hanya dimuat bila akun memegang `treasury.read` agar
     tidak membuka data brankas uang ke peninjau tanpa izin itu; aktivitas
     anggota selalu tampil. Label angka di atas batang disembunyikan di layar
     sempit agar tidak bertumpuk; nilai penuh ada di atribut `title` tiap batang
     dan total di legenda.
260. **Rekap Kepatuhan Anggota di `/deposits`.** `getDepositCompliance`
     (`src/services/deposits.ts`) membandingkan setoran `diverifikasi`/
     `menunggu` (bukan `ditolak`) seluruh anggota aktif terhadap aturan aktif
     pada periode berjalan, dikelompokkan per aturan. Kartu
     `DepositComplianceCard` hanya tampil untuk pemegang `deposits.review`:
     ringkasan "x / y memenuhi", progress bar, dan daftar anggota (terpenuhi →
     kurang dengan sisa menunggu → terlambat bila periode sudah lewat → belum
     setor). Anggota biasa tetap hanya melihat progres miliknya sendiri.

## Fase 40 - Backup, segar otomatis, pengingat setoran, PWA (keputusan)

261. **`npm run backup`** (`scripts/backup.mjs`) membaca daftar tabel dari
     OpenAPI PostgREST lalu menarik semua baris (per 1000) ke
     `backups/<zona-waktu>/` sebagai `tabel.json`, ditambah CSV untuk tabel
     transaksi utama dan `manifest.json`. Folder `backups/` sudah di
     `.gitignore`. Batasan yang disengaja: tabel `auth.*` tidak ikut (hash
     sandi), berkas Storage `bukti`/`arsip` juga tidak (API Storage tidak punya
     unduhan massal). `--batal` untuk uji kering.
262. **Segar otomatis (`AutoRefresh`) dipasang sekali di `DashboardShell`.**
     `router.refresh()` tiap 30 detik saat tab terlihat dan saat tab kembali
     fokus (bila data > 10 detik), dijeda saat ada `role=dialog/listbox`,
     popover, sheet, atau kolom isian sedang difokuskan supaya ketikan tidak
     hilang. Tidak memakai WebSocket/Realtime.
263. **Pengingat setoran di dashboard** memakai `getMyDepositProgress()` yang
     sudah ada; hanya tampil bila masih ada aturan aktif periode berjalan yang
     belum "terpenuhi". Anggota bisa langsung mengetuk kartu untuk ke
     `/deposits`.
264. **PWA**: `src/app/manifest.ts` (standalone, tema `#0B0614`, ikon 192/512
     dari `jigokubara-mark.png`), `public/sw.js` pass-through (tanpa cache agar
     data keuangan tidak basi), `PwaRegister` hanya di production. Proxy
     mengecualikan `icons/`, `docs/`, `sw.js`, `manifest.webmanifest` dan
     ekstensi pdf/js/webmanifest dari pemeriksaan sesi.
265. **Panduan peran** disalin ke `public/docs/panduan-peran.pdf` dan ditautkan
     di footer sidebar (tab baru).

## Fase 41 - Notifikasi Discord untuk antrean baru (keputusan)

266. **Cakupan: antrean baru saja** (pilihan Oyabun). Empat server action
     mengirim embed setelah RPC sukses: `createOrderAction` (withdraw &
     preorder), `submitDepositAction` + `submitDepositsAction` (setoran),
     `submitCraftingAction` (crafting), `submitBusinessDealAction` (bisnis).
     Keputusan (setuju/tolak), pembayaran, dan pengumuman belum dikirim.
267. **Pembentuk pesan murni** di `src/lib/discord-format.ts` (tanpa
     Next.js/jaringan, diuji di `scripts/discord-test.mjs`, 14 pemeriksaan):
     satu embed per kejadian dengan judul & warna per jenis, field Anggota
     (nama IC, @username, jabatan), daftar barang (maks. 10 baris, sisanya
     "+N lainnya", nilai field dipotong ≤ 1024), detail tambahan (total
     Uang Putih/Merah untuk withdraw, Nilai + status pembayaran untuk
     setoran, resep/hasil/percobaan untuk crafting, mitra + uang untuk
     bisnis), Catatan (≤ 500), footer tetap, timestamp ISO, dan `url` ke
     `/persetujuan?tab=<jenis>`. Mention role `<@&id>` hanya dipasang bila
     `DISCORD_MENTION_ROLE_ID` berisi angka 5–25 digit; `allowed_mentions`
     dibatasi ke `roles`.
268. **Pengirim** `src/lib/discord.ts` (`server-only`): URL webhook hanya
     diterima bila cocok `https://(ptb.|canary.)discord(app).com/api/webhooks/<id>/<token>`
     (di mode pengembangan, `http://localhost:<port>/api/webhooks/...` juga
     diterima untuk server tiruan). Pengiriman dijadwalkan dengan `after()`
     dari `next/server` (Next 15.1+, didukung Vercel `waitUntil`) sehingga
     tidak memperlambat respons; timeout 8 detik; kegagalan hanya
     dicatat `console.error` dan tidak pernah mengubah hasil aksi. Bila env
     kosong, tidak ada request sama sekali.
269. **Pengaturan**: `DISCORD_WEBHOOK_URL` + opsional
     `DISCORD_MENTION_ROLE_ID` (keduanya hanya server, bukan `NEXT_PUBLIC_`).
     Kartu **Notifikasi Discord** di `/settings` menampilkan status
     Aktif/Belum diatur dan tombol **Kirim pesan uji**
     (`sendDiscordTestAction`, khusus `settings.manage`/Oyabun, rate limit
     3/menit) yang langsung melaporkan hasil posting (termasuk HTTP 401/403/404
     = URL salah, 429 = dibatasi). Tanpa migrasi database.
270. **Data yang dibaca untuk embed** diambil ulang dari tabel setelah RPC
     (order_items, deposits+batch, crafting_requests, business_deal_items)
     hanya ketika `isDiscordNotificationConfigured()` true; bila query
     pengaya gagal, notifikasi dilewati dan aksi tetap sukses.
271. **Pengujian**: `npm run test:discord` masuk `npm test`; uji browser
     memakai webhook tiruan lokal (server Node di port 4599) memastikan
     tombol uji mengirim embed "Uji Notifikasi Discord" dan lapor setoran
     mengirim "Laporan Setoran Wajib Baru" dengan url
     `/persetujuan?tab=setoran`, mention role, dan field lengkap.

## Fase 43 - Notifikasi Discord tahap 2, tautan reset sandi, backup terjadwal

272. **Kabar kejadian Discord** (`src/lib/discord-events.ts`, `server-only`):
     - keputusan withdraw/setoran/crafting/bisnis (disetujui/ditolak + alasan),
     - pendapatan dibayar (`pay_payroll`),
     - pengumuman baru (hanya saat dibuat, bukan saat disunting),
     - pendaftar anggota baru (`registerAction`; user dengan `identities` kosong
       dari Supabase dianggap email sudah terdaftar dan tidak dikabarkan).
     Detail dibaca lewat klien service role (`createAdminClient`) agar peninjau
     non-Oyabun tidak perlu izin membaca profil anggota lain. Semua fungsi
     menelan galat (hanya `console.error`). Verifikasi setoran massal
     dikelompokkan per anggota (maks. 10 pesan per aksi). Mention role hanya
     untuk antrean baru, pendaftar baru, dan pesan uji; kabar keputusan tidak
     me-mention. Embed kejadian memakai footer "Jigokubara-Gumi · Notifikasi",
     warna per nada (disetujui hijau, ditolak merah, info biru, emas), deskripsi
     opsional dipotong 600 karakter, tautan ke `/orders`, `/deposits`,
     `/crafting`, `/bisnis`, `/payroll`, `/announcements`,
     `/organization?tab=pending`.
273. **Tautan reset sandi oleh Oyabun** (`createPasswordResetLinkAction`):
     khusus Oyabun, anggota target harus `active` dan bukan akun sendiri, rate
     limit 5 tautan / 10 menit per Oyabun. Memakai
     `admin.auth.admin.generateLink({ type: "recovery", redirectTo:
     `${siteUrl}/atur-ulang-sandi` })`; tautan memakai alur implisit (hash
     `#access_token&type=recovery`) yang sudah ditangani `RecoveryCatcher`.
     UI: `/organization` → Aksi (⋯) → **Tautan reset sandi** → dialog dengan
     kotak tautan + tombol **Salin**. Tautan/token tidak disimpan; audit log
     `member.reset_link` (via service role, hanya username target) dicatat.
     Label audit ditambah di `src/constants/audit.ts`.
274. **Backup terjadwal** `.github/workflows/backup.yml`: cron harian 17:00
     UTC (00:00 WIB) + `workflow_dispatch`. Tanpa `npm ci` (skrip backup hanya
     memakai modul bawaan Node). Rahasia GitHub: `NEXT_PUBLIC_SUPABASE_URL`,
     `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_PASSPHRASE`. Karena repo publik,
     arsip `tar.gz` dienkripsi `openssl enc -aes-256-cbc -salt -pbkdf2 -iter
     200000` menjadi `backup.tar.gz.enc` sebelum diunggah sebagai artifact
     (retensi 30 hari); tanpa `BACKUP_PASSPHRASE` workflow gagal dengan sengaja
     dan tidak mengunggah apa pun. Ringkasan jumlah tabel/baris ditulis ke
     step summary (tanpa isi data).

## Fase 42 - Berat halaman: pemuatan malas (keputusan)

272. **Pengukuran dulu, bukan menebak.** Build dianalisis per rute
     (`rootMainFiles` + chunk rute dari `page_client-reference-manifest`),
     lalu dicek di produksi lokal. Temuan: setiap halaman dasbor memuat
     ± 302 KB gzip JS; `supabase-js` (± 68 KB) ikut di semua halaman karena
     `RecoveryCatcher`, `motion` (± 21 KB) ikut karena `BrandFlight`, dan `zod`
     (± 49 KB) ikut di halaman akses.
273. **Supabase browser client dimuat malas.** Empat pemakainya
     (`RecoveryCatcher`, login Discord, `proof-upload`, unggah arsip) kini
     memakai `await import("@/lib/supabase/client")` di dalam cabang yang jarang
     terjadi. Login biasa tetap lewat aksi server sehingga tidak butuh klien
     peramban. Chunk Supabase hanya diunduh saat unggah/OAuth/pemulihan benar-
     benar dipakai.
274. **`BrandFlight` dipecah dua.** `brand-flight.tsx` menjadi pembungkus
     ringan (`usePathname` + `next/dynamic`), sedangkan seluruh animasi dan
     `motion/react` tinggal di `brand-flight-impl.tsx` dan hanya dimuat di rute
     beranda/halaman akses (`brand-routes.ts`). Dasbor tidak lagi mengunduh
     pustaka animasi sama sekali.
275. **Laci navigasi ponsel dan popup pengumuman dimuat malas.** Keduanya
     memakai primitif Dialog Radix. `mobile-nav.tsx` baru diunduh saat tombol
     menu ponsel ditekan (dipanaskan setelah 2 detik di layar < 1024 px), dan
     `AnnouncementPopup` hanya dirender bila memang ada pengumuman.
276. **Zod dimuat saat validasi pertama.** Empat formulir akses memakai
     `lazyZodResolver` (`src/lib/lazy-zod.ts`) yang memanggil
     `import("@/lib/validations")` di dalam resolver. Validasi tetap berjalan
     sama (pesan galat dari schema yang sama); hanya waktunya yang bergeser.
277. **Gambar dioptimasi di sumbernya, bukan lewat optimizer.** `logo.webp`
     diturunkan ke 900 px q60 (192 → 78 KB; masih tajam untuk tampil 420 px di
     2× dan latar beropasitas 0,34). `KOTAKITA.1.png` menjadi WebP (40 → 20 KB),
     `icon.png` 192 px berpalet (531 → 27 KB), `apple-icon.png`, `icon-512.png`
     dan `icon-192.png` dikompresi dengan palet. PNG sumber dipindah ke
     `docs/sumber-gambar/` agar keluar dari `public/`.
278. **Tidak memakai `next/image` optimizer untuk lambang.** Keputusan #216
     (satu URL, `unoptimized`) dipertahankan; penghematan dicapai dengan
     mengecilkan berkas sumbernya.

## Fase 44 - Rekap Discord berkala & notifikasi pelunasan withdraw

279. **Rekap mingguan/bulanan** (`src/lib/discord-recap.ts` modul murni,
     `scripts/discord-recap.mjs`, `.github/workflows/discord-recap.yml`).
     Workflow diperiksa harian 17:00 UTC (00:00 WIB); hari Senin mengirim rekap
     7 hari penuh sebelumnya, tanggal 1 mengirim rekap bulan kalender sebelumnya
     (keduanya bila bertepatan). Periode WIB. Angka diambil lewat REST service
     role: anggota aktif baru (`profiles.created_at`), withdraw
     disetujui/selesai (`orders.decided_at`), setoran diverifikasi
     (`deposits.verified_at` + total `value`), crafting/bisnis disetujui
     (`decided_at`), pendapatan dibayar (`payrolls.created_at` + total), dan
     saldo `treasury_overview`. Embed memakai nada info (mingguan) / emas
     (bulanan), footer "Jigokubara-Gumi · Rekap", tanpa mention role, tautan
     `/dashboard`. Footer kustom ditambahkan sebagai `footer?` pada
     `DiscordEventPayload` di `discord-format.ts`. Rahasia GitHub:
     `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
     `DISCORD_WEBHOOK_URL` (atau `DISCORD_RECAP_WEBHOOK_URL` untuk channel
     khusus). Skrip mendukung `--mingguan`, `--bulanan`, `--kering`,
     `--akhir=YYYY-MM-DD`; workflow manual lewat `workflow_dispatch` (`jenis`:
     mingguan/bulanan/otomatis). Log workflow tidak mencetak angka rinci karena
     repo publik; mode `--kering` di lokal mencetak payload lengkap.
280. **Pelunasan withdraw** (`notifyOrderPaymentSettled`): dipanggil dari
     `settleOrderPaymentAction` hanya bila status sebelumnya `hutang`, sehingga
     RPC idempoten tidak mengirim notifikasi ganda. Embed "Pelunasan Withdraw"
     (nada disetujui) berisi anggota, barang, Uang Putih/Merah, catatan
     pemasukan ke brankas, dan tautan `/orders`; tanpa mention.
281. **Pengujian**: `npm run test:discord` naik menjadi 27 pemeriksaan (batas
     hari WIB, periode mingguan/bulanan lintas bulan/tahun, payload rekap,
     footer kustom, tanpa mention). Uji lokal: `npm run recap -- --mingguan
     --kering` dan `--bulanan --kering` terhadap data live; pengiriman diuji ke
     server webhook tiruan lokal (1 pesan, url `/dashboard`). Pelunasan withdraw
     tidak diuji ke data live karena baris order/audit tidak dapat dihapus;
     ditutup typecheck + unit test.

## Fase 45 - Verifikasi dua langkah (2FA) Oyabun

282. **TOTP bawaan Supabase Auth**, tanpa migrasi database dan tanpa pustaka
     baru. Pendaftaran di `/profil` (kartu "Verifikasi dua langkah (2FA)",
     khusus Oyabun): `mfa.enroll({ factorType: "totp", friendlyName/issuer:
     "Jigokubara-Gumi" })` mengembalikan QR + secret sekali tampil; konfirmasi
     memakai `mfa.challengeAndVerify` sehingga sesi naik ke `aal2`. Faktor
     belum terverifikasi dari percobaan yang dibatalkan dibersihkan saat mulai
     ulang. Menonaktifkan wajib kode 6 digit yang valid; semua faktor TOTP
     dihapus. Audit `member.mfa_enabled` / `member.mfa_disabled` lewat service
     role (tanpa QR/secret). Kode QR Supabase berisi SVG mentah dengan spasi dan
     baris baru; UI meng-encode ulang menjadi data URI yang aman (Next Image
     menolak data URI semacam itu).
283. **Penegakan aal2**:
     - `src/lib/mfa.ts` (murni, diuji `scripts/mfa-test.mjs`): `hasVerifiedTotp`,
       `needsMfaChallenge` (`nextLevel === "aal2"` dan `currentLevel !== "aal2"`),
       `safeMfaNext` (menolak tautan luar, loop `/verifikasi-2fa`, halaman auth),
       `mfaVerifyHref`.
     - `src/lib/supabase/middleware.ts`: sesi dengan faktor TOTP terverifikasi
       yang masih `aal1` dialihkan ke `/verifikasi-2fa?next=…` untuk semua
       halaman internal; halaman auth/pemulihan/verifikasi dikecualikan agar
       tidak loop. Memakai `getAuthenticatorAssuranceLevel()` dari sesi lokal
       tanpa permintaan jaringan tambahan.
     - `getCurrentUserWithPermissions()` mengembalikan `null` bila masih `aal1`
       dengan faktor terverifikasi, sebagai lapis kedua untuk server action,
       layout, dan `/api/export`.
     - `loginAction` mengarahkan ke `/verifikasi-2fa` setelah kata sandi benar
       bila akun ber-2FA. `/verifikasi-2fa` memeriksa profil aktif, faktor TOTP,
       dan level; form `MfaVerifyForm` memanggil `verifyMfaCodeAction` (rate
       limit 6 percobaan / 5 menit per IP+akun) lalu memuat ulang penuh agar
       cookie `aal2` terkirim. Kode salah ditolak dengan pesan jelas.
284. **Pemulihan darurat**: `npm run mfa:reset -- email --ya`
     (`scripts/mfa-reset.mjs`) menghapus semua faktor TOTP lewat Supabase Admin
     API (`auth.admin.mfa.listFactors`/`deleteFactor`) dan mengeluarkan seluruh
     sesi akun. Tidak ada kode pemulihan di aplikasi; pemulihan dilakukan
     pemilik server dengan service role key.
285. **Pengujian**: 4 pemeriksaan `test:mfa`; uji browser dengan akun sementara
     (Oyabun + Aniki) memastikan: Aniki tidak melihat kartu; daftar 2FA
     (QR+secret) lalu kartu menjadi Aktif; login ulang diarahkan ke
     `/verifikasi-2fa?next=…`; akses `/profil` saat `aal1` dialihkan kembali ke
     verifikasi; kode salah ditolak; kode benar membuka `/profil` dan
     `/organization`; nonaktifkan 2FA mengembalikan login langsung ke dashboard;
     reset paksa CLI menghapus faktor dan login kembali tanpa 2FA. Akun uji
     dihapus; jejak audit akun uji tersisa (insert-only).

## Fase 46 - Grafik tren di Dashboard

286. Grafik `FinanceTrends` (6 bulan, WIB) yang sebelumnya hanya ada di
     `/ringkasan-keuangan` kini juga tampil di `/dashboard` untuk pengguna
     dengan izin `orders.review` atau `deposits.review` (termasuk Oyabun).
     Arus kas brankas hanya muncul bila punya `treasury.read`; aktivitas
     anggota (setoran diverifikasi vs withdraw disetujui) tampil untuk peninjau.
     Data diambil paralel dalam gelombang `Promise.all` dashboard
     (`getTreasuryTrend`, `getActivityTrend`) sehingga anggota biasa tidak
     mengirim query tambahan. Tautan "Ringkasan Keuangan" ada di header bagian.
     Komponen grafik tidak diubah; tetap dirender di server tanpa pustaka
     grafik. Diverifikasi dengan akun sementara Oyabun (grafik tampil) dan
     Aniki (tidak tampil).

## Fase 47 - Pencarian global (Ctrl+K)

287. Pencarian global berupa dialog palet perintah (Ctrl+K / Cmd+K, tombol
     "Cari…" di sidebar, ikon cari di header ponsel) untuk halaman, anggota,
     barang, pengumuman, dan arsip tanpa migrasi database. Bantuan murni di
     `src/lib/search.ts` (normalisasi kata kunci, minimal 2 karakter, encode
     tautan) diuji oleh `scripts/search-test.mjs` (4 pemeriksaan). Server action
     `globalSearchAction` memakai `getCurrentUserWithPermissions` (sesi aktif +
     aal2), batas 120 pencarian/menit per pengguna, hanya mengembalikan halaman
     yang boleh diakses, dan membatasi anggota (`active_member_directory`) ke
     `members.manage`/Oyabun serta arsip ke `archives.manage`/Oyabun. Kelompok
     Halaman selalu tampil paling atas; baris dalam Halaman diurutkan yang
     berawalan kata kunci lebih dulu. Kegagalan satu kelompok dicatat ke log dan
     kelompok lain tetap tampil. Dialog dimuat malas (`next/dynamic`, hanya saat
     dibuka), debounce 220 ms, navigasi ↑/↓/Enter/Esc, dan saran halaman saat
     kotak kosong. Diverifikasi end-to-end dengan akun sementara Oyabun dan
     Aniki: pencarian halaman + Enter, anggota (Oyabun) menuju
     `/organization?tab=members&status=all&q=…`, barang menuju `/brankas?q=…`,
     pengumuman, tanpa hasil, minimal 2 karakter, serta Aniki tidak melihat
     Organisasi/anggota tetapi tetap bisa mencari barang. Akun uji dihapus.

## Fase 48 - Animasi ringan

288. Animasi antarmuka panel internal ditambahkan murni lewat CSS di
     `globals.css` (tanpa dependensi atau JavaScript baru) dan hanya
     menganimasikan `opacity`/`transform`. Cakupannya: `.page-enter` pada
     pembungkus konten utama di `DashboardShell` (dengan `key={pathname}`
     sehingga berjalan ulang saat rute berganti, tetapi tidak saat tab/filter
     berubah), `.stagger-item` + `staggerStyle` pada bagian Dashboard, kartu
     statistik Brankas/Setoran Wajib/Ringkasan Keuangan, serta kartu yang sudah
     memakai stagger (barang, pengumuman, arsip, kelola, katalog withdraw,
     resep crafting). Batang grafik (`BarPairChart`) tumbuh dari dasar dengan
     jeda berurutan; `Progress` memakai `.progress-fill` dengan variabel
     `--progress-x`; skeleton memakai kilau `.skeleton-shimmer`; titik status
     "Menunggu" berdenyut pelan (`.soft-pulse`); lencana angka muncul sekali
     (`.badge-pop`); garis aktif dan ikon sidebar ikut bertransisi. Efek angkat
     `.hover-lift` (translateY -2px) hanya aktif pada `(hover: hover)` dan
     `(pointer: fine)`. `prefers-reduced-motion: reduce` mematikan semua animasi
     baru, efek angkat, dan `scroll-behavior: smooth`. Diverifikasi dengan akun
     sementara Oyabun (dihapus): nama/durasi animasi halaman, stagger, 24 batang
     grafik, progres, hover-lift (-2px), animasi berjalan ulang saat pindah ke
     Brankas, mode hemat gerak (`animation-name: none`, `scroll-behavior: auto`),
     dan tampilan ponsel tanpa error konsol.

## Fase 49 - Ekspor Excel dan PDF

289. Ekspor data kini tersedia dalam CSV, Excel (.xlsx), dan PDF (.pdf) lewat
     `?format=csv|xlsx|pdf` pada route `/api/export/[dataset]` (tanpa format =
     CSV). Layanan `src/services/export.ts` mengembalikan `ExportTable` netral
     (header + baris nilai mentah) sehingga aturan filter dan izin tetap satu
     sumber. `ExportButton` menjadi menu dropdown dengan tiga pilihan; label
     halaman disesuaikan menjadi "Ekspor", "Ekspor audit", dan seterusnya.
     Excel dibentuk sendiri di `src/lib/xlsx.ts` (ZIP deflate + SpreadsheetML)
     tanpa pustaka tambahan: header beku, filter otomatis, lebar kolom, angka
     sebagai sel angka asli, teks `inlineStr` (aman dari injeksi rumus), sel
     dipotong 32.767 karakter. PDF memakai `pdf-lib` (hanya server, tidak masuk
     bundle klien) di `src/lib/pdf.ts`: A4 lanskap, header berulang, footer
     nomor halaman, angka berformat ribuan Indonesia, teks non-WinAnsi
     disaring/diganti, teks panjang maksimal 3 baris per sel, dan dibatasi
     `PDF_MAX_ROWS = 2000` baris pertama dengan catatan di bawah judul
     (Excel/CSV tetap seluruh data). CSV tetap angka mentah/BOM/CRLF/anti-formula.
     Format tidak dikenal ditolak `400`, tanpa sesi `401`, tanpa izin `403`.
     `scripts/export-test.mjs` menguji 9 hal (format, CSV matrix, nama berkas,
     nama lembar, struktur XLSX + tipe sel, batas teks, PDF valid, karakter non-
     WinAnsi, paginasi). Diverifikasi di browser dengan akun sementara Oyabun
     (dihapus): menu lebar 192px, unduhan CSV/Excel/PDF dari `/transactions`
     dan `/brankas`, filter `akun=putih` terbawa, XLSX dibaca pustaka pembaca
     Excel (32 dan 61 baris, angka asli), PDF transaksi 1 halaman dan stok 3
     halaman tampil rapi, `400` format salah, `401` tanpa sesi, tanpa error
     konsol.

## Fase 50 - E2E Playwright di CI

290. E2E browser memakai `@playwright/test` 1.65.2 (Chromium saja) dengan
     `playwright.config.ts`. Uji tidak pernah menyentuh Supabase live:
     `e2e/mock-supabase.mjs` adalah server Supabase tiruan statis (hanya token,
     user, dan profil Waka aktif; tanpa operasi tulis) di 127.0.0.1:54321, dan
     CI membangun aplikasi dengan
     `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`.
     `e2e/smoke.spec.ts` (10 uji) mencakup beranda, validasi login/daftar/lupa
     sandi, pesan query login, halaman akses ditolak, pengalihan rute internal
     dengan `next`, penolakan 401 semua dataset ekspor dalam tiga format,
     manifest/service worker/ikon/logo/panduan, dan lebar ponsel.
     `e2e/auth.spec.ts` (2 uji, aktif bila `E2E_MOCK_SUPABASE=1`) menguji sandi
     salah, login mengikuti `next=/profil`, data profil Waka, keluar, dan dialog
     **Bayar** di `/payroll` (potongan hutang, dibayar bersih, sisa hutang,
     centang potong bisa dilepas). Total 12 uji. Supabase tiruan kini memegang
     izin `payroll.pay` dan dua baris `earnings_overview` statis. CI menjalankan
     `npx playwright install --with-deps chromium` lalu `npm run test:e2e`
     setelah build, dan mengunggah laporan saat gagal. Tanpa database, tanpa
     migrasi, tanpa secret.

## Fase 51 - Potong hutang otomatis di Payroll (migrasi 0055)

291. Migrasi `0055` (`20261210005500_payroll_debt_offset.sql`) menambahkan
     pembayaran hutang sebagian dan potong hutang otomatis saat Payroll:
     kolom `orders.paid_bersih`/`paid_kotor` (backfill order lama yang sudah
     lunas dan disetujui/selesai), kolom `payrolls.debt_offset_putih`,
     `debt_offset_kotor`, `debt_orders`, view `earnings_overview` yang kini
     memisah pendapatan putih/merah dan menyertakan sisa hutang per anggota,
     serta `pay_payroll(p_user_id, p_note, p_deposit_ids, p_offset_debt)` dengan
     default `p_offset_debt = true` (signature 3 argumen lama dihapus agar
     tidak ambigu). Aturan: hutang putih hanya dipotong dari pendapatan putih,
     merah dari merah; order terlama (`created_at`, `id`) lebih dulu; boleh
     sebagian; `payment_status` tetap `hutang` sampai sisa kedua mata uang nol,
     lalu trigger `orders_prepare_payment` menjadikannya `lunas`; order lunas
     tidak dapat kembali menjadi hutang. Trigger `record_order_income` kini
     mencatat pemasukan per selisih `paid_*` (indeks unik `(order_id, account_id)`
     diganti indeks biasa) sehingga potongan sebagian dan pelunasan manual sisa
     tercatat bertahap; total pemasukan tetap sama dengan nilai order. Brankas
     mencatat pengeluaran bruto (trigger 0051) dan pemasukan pelunasan, sehingga
     saldo bersih turun sebesar uang tunai yang dibayarkan (bruto - potongan).
     `payrolls.total_amount` tetap bruto; `debt_orders` menyimpan rincian
     `{order_id, putih, kotor}`; audit log `payroll.pay` memuat potongan dan
     `net_amount`. Dialog `/payroll` menampilkan rincian dan centang **Potong
     hutang withdraw** (bawaan aktif); `/ringkasan`, `/ringkasan-keuangan`,
     `/persetujuan` tab Hutang, dan riwayat `/order` menampilkan sisa hutang
     setelah potongan. Ekspor payroll dan withdraw mendapat kolom bruto,
     potongan/dibayar, dan sisa hutang. Kode membaca kolom baru dengan fallback
     ke skema lama (UI menyembunyikan potongan dan memanggil RPC 3 argumen bila
     migrasi belum jalan), jadi deploy tetap aman sebelum `0055` dijalankan.
     `scripts/payroll-offset-test.mjs` (`npm run test:offset`) menguji 37
     pemeriksaan; `scripts/debt-test.mjs` naik menjadi 16 pemeriksaan.

## Fase 52 - Polish tampilan Elegan Gelap Emas

292. **Polish visual ringan tanpa beban tambahan.** Paket 1 "Elegan Gelap
     Emas" mempercantik komponen global dengan CSS statis saja (gradient,
     border, bayangan) tanpa `blur` baru, tanpa pustaka/JS baru, tanpa migrasi,
     dan tanpa perubahan logika bisnis; animasi yang sudah ada tetap memakai
     transform/opacity dan dihormati `prefers-reduced-motion`. Perubahan:
     (a) `--radius` naik `0.375rem` -> `0.5rem`; (b) `.surface-panel` diberi
     kilau emas halus dan highlight dalam; (c) kelas baru `.stat-panel` untuk
     kartu statistik (garis emas atas + kilau kanan atas) dipakai di
     `/brankas` (ikon dalam medali emas), `/deposits`, `/payroll`, `/ringkasan`,
     dan `/ringkasan-keuangan`; (d) `PageHeader` diberi watermark asanoha tipis
     di desktop, garis emas bawah, dan garis aksen sebelum eyebrow;
     (e) `.table-shell` untuk `Table` dan tabel transaksi manual (panel kaca
     gelap, border emas tipis, header gelap, hover emas lembut); (f) `StatusBadge`
     dengan highlight dalam dan titik bercahaya; (g) `EmptyState` dengan medali
     ikon lebih besar, cincin dalam, dan pendar radial; (h) tombol utama dengan
     highlight dalam dan bayangan lembut — sengaja tetap `bg-primary` agar
     tombol yang menimpa `bg-gold` tidak tertutup gradient. Sidebar dan halaman
     login sengaja belum diubah (paket berikutnya); lihat Fase 53. Jumlah uji
     tidak berubah: `npm test` dan 12 E2E Playwright tetap lulus; tidak ada
     berkas migrasi baru.

## Fase 53 - Polish sidebar & halaman akses

293. **Lanjutan Paket 2 "Elegan Gelap Emas".** Sidebar desktop, laci navigasi
     ponsel, dan kartu halaman akses (masuk, daftar, lupa sandi, atur sandi, 2FA,
     gerbang pemulihan) dipercantik dengan CSS statis tanpa dependensi baru,
     tanpa migrasi, tanpa perubahan logika, dan tanpa `blur` tambahan.
     (a) `.sidebar-surface`: pendar emas di puncak + watermark asanoha yang
     diredupkan lapisan gelap 64% + gradasi gelap, dipakai `<aside>` desktop
     dan `SheetContent` ponsel; sidebar desktop kini opak sehingga
     `backdrop-blur` lama dilepas (lebih ringan). (b) Header sidebar punya garis
     emas tipis di bawah logo. (c) Label grup diawali garis emas pendek; ikon
     item berada dalam kotak `size-6`; item aktif memakai gradasi emas, border
     emas tipis, highlight dalam, dan garis vertikal emas berpendar; item
     nonaktif menyalakan kotak ikon saat hover. (d) Kolom cari dan kartu akun
     di kaki sidebar ber-border emas tipis dengan gradasi halus. (e) Kelas
     `auth-frame` pada `AuthFormFrame` memberi sudut emas 52px (kiri atas,
     kanan bawah) pada kartu form dan garis emas sebelum label eyebrow di
     `CardHeader`, tanpa mengubah ukuran kartu agar animasi `AuthFormFrame`
     tetap akurat; kolom form mendapat pendar radial emas tipis di desktop.
     Seluruh pemeriksaan tetap sama: typecheck, lint, `npm test`, build, dan 12
     E2E Playwright lulus; tidak ada migrasi baru.

## Fase 54 - Penyelarasan landing & hero Dashboard

294. **Penutup Paket 2 "Elegan Gelap Emas".** Landing page (`/`) dan kartu hero
     Dashboard diselaraskan dengan ornamen emas Fase 52–53 tanpa dependensi,
     migrasi, atau perubahan logika. (a) Landing: tombol **Masuk** diberi
     bayangan emas + highlight dalam + `hover-lift`; **Daftar anggota** berborder
     emas tipis dengan latar transparan yang menyala saat hover; keduanya
     `rounded-lg`. Kolom teks hero di desktop mendapat kurung sudut emas (kiri
     atas, kanan bawah) dengan offset negatif agar teks dan titik penerbangan
     lambang tidak bergeser; kurung disembunyikan di ponsel. (b) Dashboard:
     dua bola `blur-3xl` dekoratif di hero diganti dua lapisan radial-gradient
     statis (lebih ringan), ditambah `stat-panel`, kurung sudut emas, cincin
     emas pada avatar, dan garis pemisah vertikal emas pada baris statistik;
     kartu Uang Putih/Merah memakai `stat-panel`. Seluruh pemeriksaan tetap:
     typecheck, lint, `npm test`, build, dan 12 E2E Playwright lulus; tidak ada
     migrasi baru.

## Fase 55 - Rapikan tema emas

295. **Mengurangi efek dekoratif pada tema "Elegan Gelap Emas".** Setelah
     percobaan recolor Royal Purple dibatalkan (branch lokal dihapus), tema asli
     dirapikan agar lebih tenang: pendar/blob blur, gradien bertumpuk, ornamen
     (kurung sudut, asanoha, watermark sidebar, belah ketupat GoldDivider,
     garis scan, partikel api), dan animasi dekoratif (fade-up, drift, float,
     turn, ember, scan, stagger, page-in, bar-rise, badge-pop, hover-lift)
     dilepas. Identitas emas tetap: Cinzel, wordmark, logo, bingkai tipis,
     latar gelap plum dengan tekstur seigaiha tipis. Yang tersisa hanya animasi
     fungsional: progress bar, shimmer skeleton, denyut titik status menunggu,
     dan transisi identitas terbang `BrandFlight` (kurung sudut pada lapisan
     terbang ikut dilepas). `src/lib/stagger.ts` dihapus; `.stat-panel`,
     `.auth-frame`, dan `.asanoha-overlay` tidak lagi didefinisikan.
     Pemeriksaan tetap sama: typecheck, lint, `npm test`, build, dan 12 E2E
     Playwright lulus; tidak ada migrasi baru.

## Fase berikutnya (belum dikerjakan)

119. Notifikasi Discord lengkap (Fase 41, 43, 44), 2FA Oyabun (Fase 45),
     grafik tren di dashboard (Fase 46), pencarian global (Fase 47), animasi
     ringan (Fase 48), ekspor CSV/Excel/PDF (Fase 49), E2E Playwright di CI
     (Fase 50), potong hutang otomatis di Payroll (Fase 51), polish
     tampilan Elegan Gelap Emas (Fase 52), polish sidebar dan halaman akses
     (Fase 53), penyelarasan landing & hero Dashboard (Fase 54), serta
     perapian tema emas (Fase 55) sudah ada.
     Gambar barang yang belum ada (item 121) dibiarkan memakai ikon kategori
     atas keputusan pemilik proyek; tidak ada backlog wajib yang tersisa.
120. Ekspor CSV dan ringkasan statistik dashboard sudah dikerjakan pada Fase 11;
     grafik tren 6 bulan sudah ada di Ringkasan Keuangan dan Dashboard (Fase
     46); ekspor Excel (.xlsx) dan PDF (.pdf) asli sudah ada sejak Fase 49
     (item 289). Tidak ada sisa untuk item ini.
121. Lima barang Disnaker belum punya berkas gambar: Bulu Babi, Bulu Rubah,
     Kotoran Hewan, Pupuk, dan Serbuk Kayu. Semuanya tampil dengan ikon kategori
     dan dibiarkan begitu karena jarang dipakai. Empat Attachment (EXTENDED
     PISTOL, EXTENDED SMG, SUPRESOR SMG, COMPENSATOR PYTHON) sudah dipetakan ke
     gambar yang tersedia sejak migrasi `0044`; FULL SET adalah bundle sehingga
     tidak memakai gambar barang. Peluru .22 Long Rifle sudah punya ikon sejak
     migrasi `0036`.
122. Pengaturan organisasi sengaja dibatasi empat kunci. Menambah preferensi baru
     berarti menambah migrasi dan memperbarui whitelist di RPC.
123. Logo pada halaman login/daftar tetap memakai berkas bawaan karena rute
     publik tidak boleh membaca `organization_settings`.
124. **Alamat produksi sudah aktif:** `https://jigokubara-gumi.vercel.app`
     (proyek Vercel `jigokubara-gumi`). Variabel `NEXT_PUBLIC_SITE_URL` di
     Vercel diisi alamat tersebut untuk production, preview, dan development.
     `SUPABASE_SERVICE_ROLE_KEY` disimpan sebagai *sensitive* sehingga tidak
     bisa dibaca ulang dari dashboard, hanya ditimpa.
125. **Site URL & Redirect URL di Supabase harus diperbarui manual.** Tanpa itu
     tautan konfirmasi dan pemulihan sandi dari email tetap menunjuk ke
     `localhost`. Daftar alamat yang perlu didaftarkan ada di README §4.3.