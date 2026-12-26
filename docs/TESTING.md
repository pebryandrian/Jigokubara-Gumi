# Pengujian

## 0. Ringkasan Terakhir

| Perintah | Hasil |
|---|---|
| `npm run lint` | Lulus, 0 error |
| `npm run typecheck` | Lulus |
| `npm run build` | Lulus, 35 rute + proxy |
| `npm run test:db` | **329 pemeriksaan lulus**, 0 gagal (offline, PGlite) |
| `npm run test:csv` | **9 pemeriksaan lulus**, 0 gagal (pembentuk CSV) |
| `npm run test:dates` | **7 pemeriksaan lulus**, 0 gagal (helper tanggal) |
| `npm run test:stock` | **13 pemeriksaan lulus**, 0 gagal (stok, harga & paket) |
| `npm run test:pcs` | **7 pemeriksaan lulus**, 0 gagal (konversi data lama) |
| `npm run test:ammo` | **4 pemeriksaan lulus**, 0 gagal (ikon amunisi) |
| `npm run test:redirect` | **8 pemeriksaan lulus**, 0 gagal (validasi tujuan `next`) |
| `npm run test:preorder` | **19 pemeriksaan lulus**, 0 gagal (preorder senjata) |
| `npm run test:income` | **20 pemeriksaan lulus**, 0 gagal (pemasukan withdraw otomatis) |
| `npm run test:debt` | **16 pemeriksaan lulus**, 0 gagal (hutang putih + merah, sisa & offset) |
| `npm run test:offset` | **37 pemeriksaan lulus**, 0 gagal (potong hutang otomatis di Payroll) |
| `npm run test:e2e` | **12 uji lulus** (10 smoke + 2 login/profil/payroll dengan Supabase tiruan) |
| `npm run check:supabase` | **Semua lulus** terhadap proyek Supabase nyata |
| `npm run check:security` | **48/48 lulus** terhadap proyek Supabase nyata |
| Uji browser lokal (desktop + mobile) | Lulus, 0 console error, 0 HTTP ≥ 400 |
| Uji browser produksi (Vercel) | Lulus, 12 halaman + 2 mobile + ekspor CSV |
| Bundle client | Tidak ada secret key; hanya publishable key (memang publik) |

Akun uji yang dipakai tercatat di [`TEST_ACCOUNTS.md`](TEST_ACCOUNTS.md).

## 1. Hasil Otomatis Offline

| Perintah | Hasil |
|---|---|
| `npm run lint` | Lulus, 0 error |
| `npm run typecheck` (`tsc --noEmit`) | Lulus |
| `npm run build` | Lulus, 35 rute + proxy |
| `npm run test:db` | **329 pemeriksaan lulus**, 0 gagal |
| `npm run test:csv` | **9 pemeriksaan lulus**, 0 gagal |
| `npm run test:dates` | **7 pemeriksaan lulus**, 0 gagal |
| `npm run test:stock` | **13 pemeriksaan lulus**, 0 gagal |
| `npm run test:pcs` | **7 pemeriksaan lulus**, 0 gagal |
| `npm run test:ammo` | **4 pemeriksaan lulus**, 0 gagal |
| `npm run test:redirect` | **8 pemeriksaan lulus**, 0 gagal |
| `npm run test:preorder` | **19 pemeriksaan lulus**, 0 gagal |
| `npm run test:income` | **20 pemeriksaan lulus**, 0 gagal |
| `npm run test:debt` | **16 pemeriksaan lulus**, 0 gagal |
| `npm run test:offset` | **37 pemeriksaan lulus**, 0 gagal |
| `npm run test:e2e` | **12 uji lulus** (butuh `npm run build`; CI memakai Supabase tiruan) |

`npm run test:db` menjalankan PostgreSQL via **PGlite** dengan mock skema `auth`
Supabase, lalu mengeksekusi seluruh migrasi, seed, bootstrap, dan skenario
keamanan. Cakupannya:

- 3 rank (Oyabun/Waka/Aniki), 15 permission, 28 pemetaan rank-permission, `org_name`.
- Trigger `auth.users` → profil `pending` tanpa rank.
- Oyabun: `is_oyabun`, seluruh permission. Waka: 11 izin operasional. Aniki: 2
  izin baca, tanpa `members.approve`/`members.manage`/`settings.manage`/`audit.read`.
- Anggota tidak dapat mengubah `status`, `rank_id`, atau `rejection_reason`
  miliknya lewat UPDATE langsung; kolom non-sensitif tetap boleh. Oyabun juga
  diblokir dari mengubah kolom sensitif akunnya sendiri lewat tabel.
- Username duplikat ditolak trigger dan tidak menyisakan auth user.
- `created_at` profil tidak dapat diubah; menghapus auth user tidak
  menghapus/merusak `activity_logs`.
- Anggota tidak dapat membaca profil anggota lain lewat tabel, tetapi dapat
  membaca direktori aktif non-sensitif. Pengguna pending tidak melihat direktori.
- Anggota tidak dapat INSERT `activity_logs`; tanpa `audit.read` melihat 0 baris.
- Aniki ditolak RPC `approve_member`; Oyabun berhasil.
- Oyabun tidak dapat mengubah jabatan/status akunnya sendiri.
- `approve_member`, `reject_member`, `change_member_rank`,
  `set_member_status` mengubah data + menulis audit log before/after.
- UPDATE/DELETE/TRUNCATE `activity_logs` diblokir trigger, termasuk sebagai admin.
- RLS referensi & pengaturan organisasi.
- `is_username_available` mendeteksi duplikat.
- `seed.sql` idempoten dan `bootstrap_oyabun.sql` idempoten.

### Fase 2 — Brankas

- Seed 5 kategori dan 65 barang (26 Disnaker, 12 Haram, 19 Prepare, 4 Attachment, 4 Alat Rampok/Heist).
- Harga, jenis uang (`kotor` untuk 4 attachment), dan `NULL` untuk Rolex.
- Stok awal 0 dan seluruh status `habis`.
- Aniki dapat membaca katalog, tetapi ditolak `save_category`,
  `record_stock_movement`, dan INSERT langsung ke `items`.
- Pengguna pending melihat 0 barang (RLS).
- Waka memiliki `catalog.manage` + `inventory.manage`, tanpa `audit.read`.
- Restock menambah stok, menulis `stock_movements` dan `activity_logs`.
- Koreksi tanpa alasan ditolak; koreksi yang membuat stok negatif ditolak.
- Ambang minimum mengubah status menjadi `menipis`.
- Barang/kategori baru dapat dibuat; nama duplikat dalam satu kategori ditolak.
- UPDATE/DELETE/TRUNCATE `stock_movements` diblokir trigger, termasuk sebagai admin.

### Fase 3 — Order

- Order baru berstatus `menunggu`, stok fisik belum berubah.
- `reserved_stock` naik sesuai jumlah, `available_stock` turun.
- Order melebihi stok tersedia ditolak.
- Aniki tidak dapat ACC order (butuh `orders.review`).
- ACC mengurangi stok fisik, melepas reservasi, dan menulis pergerakan `order`.
- Waka tidak dapat ACC order miliknya sendiri.
- Tolak tanpa alasan minimal 5 karakter ditolak.
- Penolakan dan pembatalan melepas stok cadangan.
- Hanya pemilik order yang dapat membatalkan ordernya.
- Order menunggu belum dapat ditandai selesai.
- Koreksi stok yang membuat fisik turun di bawah cadangan ditolak.
- Anggota hanya melihat order sendiri; Waka melihat seluruh order.
- Harga snapshot tersimpan di `order_items`.

### Fase 4 — Treasury

- 2 akun saldo tersedia; saldo awal 0.
- Aniki tanpa `treasury.write` ditolak mencatat transaksi.
- Pemasukan menambah saldo dan langsung berstatus `disetujui`.
- Pemasukan Uang Putih tidak mengubah Uang Merah (dan sebaliknya).
- Pengeluaran melebihi saldo ditolak.
- Pengajuan penarikan berstatus `menunggu` dan **belum** mengurangi saldo.
- Aniki ditolak menyetujui penarikan (hanya Oyabun).
- Persetujuan Oyabun mengurangi saldo tepat satu kali.
- Penolakan penarikan tidak mengubah saldo.
- Pengaju dapat membatalkan pengajuannya sendiri.
- Nominal transaksi tidak bisa diubah; transaksi tidak bisa dihapus.
- Pengguna pending tidak melihat transaksi keuangan.

### Fase 5 — Setoran Wajib & Payroll

- Aniki ditolak mengatur aturan setoran (butuh `deposits.rules`).
- Aturan setoran dibuat dan menulis audit log.
- Setoran baru berstatus `menunggu`, stok dan pendapatan **belum** berubah.
- Nilai setoran = jumlah × harga setor (snapshot).
- Anggota tidak dapat memverifikasi setorannya sendiri.
- Verifikasi menambah stok fisik dan pendapatan anggota.
- Pergerakan stok `setoran` tercatat dengan `reference_id = deposit_id`.
- Penolakan setoran tidak mengubah stok maupun pendapatan.
- Pemegang `payroll.pay` tidak dapat membayar pendapatannya sendiri.
- Aniki ditolak membayar payroll.
- Payroll mencatat total, jumlah setoran, pelaku, dan mengunci setorannya.
- Setoran yang sudah dibayar tidak dapat dibayar ulang.
- Jumlah setoran tidak bisa diubah; setoran tidak bisa dihapus.
- Barang tanpa harga setor tidak dapat disetor.
- Anggota hanya melihat setoran dan baris pendapatannya sendiri.
- Waka melihat rekap pendapatan seluruh anggota.

### Fase 6 — Deposit/Withdraw

- Disnaker & Barang Haram: `is_sellable = false`, `sell_price` kosong.
- Prepare, Attachment, Alat Rampok/Heist: `is_sellable = true`.
- Stok brankas dihitung per pcs (`pack_size` × stok satuan).
- Barang setoran ditolak saat diambil lewat `create_order`.
- Barang jualan ditolak saat disetor lewat `submit_deposit`.
- Setoran tanpa aturan tetap tercatat dengan `rule_id = null`.
- `submit_deposits` membuat beberapa baris dengan `batch_id` sama.
- Bukti di folder pengguna lain ditolak ("Bukti tidak valid").
- Halaman `/order` menampilkan tab Deposit, Barang Disnaker & Barham, dan
  Riwayat. Tab Disnaker/Barham hanya berisi barang dagang yang sudah bisa dijual.
- Halaman `/po` (menu **Withdraw Prepare**) menampilkan etalase kartu: toggle
  Item Satuan / Paket & Bundle, filter ketersediaan, pencarian, pill kategori,
  keranjang menempel, dan dialog checkout (catatan wajib, bukti opsional,
  Lunas/Hutang). Urutan kartu: senjata, vest/armor, peluru, paket, attachment,
  lalu alat heist paling bawah.
- `?tab=withdraw` dan `?tab=ambil` pada `/order` dialihkan ke `/po`.
- Tab **Preorder Senjata** di `/po` memuat semua senjata termasuk yang stoknya
  kosong; baris preorder tidak mencadangkan stok dan ACC ditolak bila stok belum
  cukup. `/po/daftar` menampilkan siapa memesan apa.
- **Pemasukan withdraw otomatis (0046)**: ACC order lunas menambah Uang Putih/
  Merah saat itu juga; order hutang baru menambah saldo ketika **Tandai lunas**.
  Order ditolak tidak menambah saldo, dan ACC berulang tidak menggandakan saldo.
- **Hutang withdraw menghitung Uang Putih + Uang Merah.** `src/lib/debt.ts`
  menjumlahkan `total_bersih` dan `total_kotor`; sebelumnya order yang seluruhnya
  Uang Merah tampil Rp0. Total dipisah per mata uang di kartu dan rekap.
- **Ringkasan Keuangan punya rekap dua arah per anggota**: kantor belum bayar,
  hutang withdraw, dan selisihnya. Tersedia pencarian nama/username serta urutan
  nama atau hutang terbesar. Bagian Hutang Withdraw kini dikelompokkan per
  anggota, dengan nilai "Menunggu ACC" terpisah.
- Deposit/withdraw banyak barang: satu batch, catatan wajib, bukti screenshot.
- `/brankas` tidak memiliki tombol aksi (hanya melihat stok).
- Ikon barang terisi di `items.image_path` untuk 53 barang; 12 barang memakai
  ikon kategori.
- Ikon baru 128×128 terpasang untuk 12 barang: tiga peluru (`.50 BMG`,
  `7.62x39`, `.44 Magnum`), Alat Peretas, Kulit Babi, tiga bibit, Singkong
  Mentah, dan tiga Paketan (Jamur/Singkong/Borax).
- Migrasi `0036` memperbaiki gambar amunisi yang tertukar: `.44 Magnum`
  memakai `44magnum-ammo.webp`, `.22 Long Rifle` memakai
  `ammo-22longrifle.webp`.
- WM Pistol, DA Revolver, dan Mini SMG ada di Prepare dengan sub-kategori
  Senjata dan ikon masing-masing.
- `orders.payment_status` menyimpan `lunas`/`hutang`; `create_order` menerima
  `p_payment_status` dan menolak nilai asing.
- `settle_order_payment` hanya untuk `orders.review`, hanya setelah order
  disetujui, idempoten, dan menulis audit `order.payment.settled`.

### Fase 7 — Arsip & Pengumuman

- `announcements` hanya terbaca anggota aktif; akun pending melihat 0 baris.
- Waka (punya `announcements.manage`) dapat menerbitkan, mengubah, dan menghapus
  pengumuman; Aniki ditolak.
- Setiap perubahan pengumuman menulis audit log.
- `archive_documents` hanya terbaca pemegang `archives.manage`.
- RPC arsip menolak jalur berkas di luar folder pengunggah, kategori asing, dan
  berkas melebihi 20 MB.
- `delete_archive_document` mengembalikan jalur berkas agar storage dibersihkan.
- Migrasi `0023` idempoten saat dijalankan ulang.

### Fase 8 — Master Data & Pengaturan

- Oyabun dapat menyimpan `org_name`, `org_tagline`, `contact_discord`; Waka
  ditolak ("pengelola pengaturan").
- Kunci pengaturan di luar whitelist ditolak.
- Nama organisasi terlalu pendek dan URL logo tanpa skema ditolak.
- Setiap perubahan menulis audit log `settings.update`.
- Anggota biasa tetap dapat membaca pengaturan (dipakai shell).

### Potong hutang otomatis di Payroll (migrasi 0055)

- `npm run test:offset`: 37 pemeriksaan PGlite menjalankan seluruh migrasi.
  - `earnings_overview` memisah pendapatan putih/merah dan menghitung sisa
    hutang per mata uang.
  - Potongan sebagian: pendapatan putih 300rb memotong order putih 400rb
    (sisa 100rb); pendapatan merah tidak memotong hutang putih.
  - Order terlama dilunasi lebih dulu; order kedua menerima sisa potongan.
  - Order menjadi `lunas` saat sisa putih dan merah nol; pelunasan manual
    melunasi sisa dan mencatat pemasukan hanya sebesar sisa.
  - Order campuran putih + merah dipotong sesuai mata uang masing-masing.
  - `p_offset_debt = false` melewati potongan; panggilan 3 argumen memakai
    default potong otomatis.
  - Brankas mencatat pengeluaran bruto dan pemasukan pelunasan bertahap;
    saldo bersih sama dengan uang tunai yang dibayarkan.
  - Audit log `payroll.pay` memuat potongan, rincian order, dan `net_amount`.
- `npm run test:debt`: 16 pemeriksaan helper murni (sisa hutang, offset per
  mata uang, urutan order terlama, `payrollDebtOffset`, `payrollNetAmount`).
- Cek manual: buat setoran terverifikasi dan order hutang, buka `/payroll` →
  **Bayar** → pastikan rincian potongan dan **Dibayar bersih** tampil; setelah
  bayar, order berubah menjadi lunas/sebagian, sisa hutang tampil di
  `/ringkasan-keuangan`, dan saldo brankas turun sebesar dibayar bersih.

### Polish tampilan Elegan Gelap Emas (Fase 52)

Tidak ada perubahan skema atau logika; jumlah pemeriksaan otomatis tetap.
Cek visual manual (desktop dan ponsel, mode terang gelap tidak berubah):

- `/brankas`, `/deposits`, `/payroll`, `/ringkasan`, `/ringkasan-keuangan`:
  kartu statistik memiliki garis emas tipis di atas dan kilau halus; ikon
  `/brankas` berada dalam medali emas.
- Header halaman menampilkan garis aksen sebelum eyebrow dan garis emas pendek
  di bawah header; watermark asanoha hanya tampak samar di desktop.
- `/transactions` dan tabel `Table` (mis. `/audit-log`, `/persetujuan`):
  panel kaca gelap dengan border emas tipis, header gelap, hover baris emas.
- Tombol emas (`Bayar`, `Setujui`, `Simpan`) tetap emas; tombol utama tetap
  ungu dengan highlight dalam; badge status memiliki titik bercahaya.
- `prefers-reduced-motion`: animasi kartu/header berhenti, tidak ada gerak
  paksa.

### Polish sidebar & halaman akses (Fase 53)

Tidak ada perubahan skema atau logika; jumlah pemeriksaan otomatis tetap.

- Sidebar desktop dan laci ponsel: pendar emas di puncak, watermark asanoha
  samar, garis emas di bawah logo, label grup bergaris emas, ikon dalam kotak
  kecil, item aktif bergradasi emas dengan garis vertikal kiri, kartu akun
  ber-border emas.
- Halaman `/login`, `/register`, `/lupa-sandi`, atur sandi, 2FA: kartu punya
  sudut emas di kiri atas dan kanan bawah serta garis emas sebelum eyebrow;
  ukuran kartu tidak berubah dan transisi masuk ↔ daftar tetap mulus.
- `prefers-reduced-motion` dan lebar ponsel tetap aman (uji E2E lebar ponsel
  lulus).

### Penyelarasan landing & hero Dashboard (Fase 54)

Tidak ada perubahan skema atau logika; jumlah pemeriksaan otomatis tetap.

- Landing `/` desktop: kurung sudut emas tipis di kiri atas dan kanan bawah
  kolom teks hero; tombol **Masuk** berbayangan emas dan **Daftar anggota**
  berborder emas tipis; ponsel tetap tanpa gulir horizontal (diuji E2E).
- Dashboard `/dashboard`: hero memakai garis emas atas dan kurung sudut emas;
  latar dekoratif berupa radial-gradient statis (tanpa bola `blur-3xl`);
  avatar bercincin emas; statistik dipisah garis vertikal emas di desktop;
  kartu Uang Putih dan Uang Merah bergaris emas tipis di atas.

### Rapikan tema emas (Fase 55)

Tidak ada perubahan skema atau logika; jumlah pemeriksaan otomatis tetap.
Cek visual manual (desktop dan ponsel):

- Landing `/`: tanpa blob blur, partikel api, pendar berputar, garis scan,
  kurung sudut, atau animasi masuk; lambang polos, wordmark emas, tombol
  **Masuk** emas datar dan **Daftar anggota** berbingkai tipis.
- `/login` dan halaman akses lain: panel kiri tanpa blob/asanoha; kartu form
  polos tanpa sudut dekoratif; transisi masuk ↔ daftar tetap mulus.
- Sidebar dan topbar ponsel: permukaan datar tanpa pendar/watermark; menu
  aktif blok `sidebar-accent` dengan garis emas kiri tanpa glow.
- `/dashboard`, `/brankas`, `/payroll`, `/ringkasan-keuangan`, `/order`:
  kartu datar berborder tipis, tanpa gradien warna, tanpa efek angkat, tanpa
  animasi bergilir; grafik batang tidak beranimasi tumbuh.
- `prefers-reduced-motion`: progress, shimmer skeleton, dan denyut status
  berhenti; tidak ada gerak paksa.

### Status pembayaran setoran (migrasi 0025)

- Setoran dapat dikirim sebagai `lunas` atau `hutang`; nilai lain ditolak.
- Setoran **lunas** tidak menambah `unpaid_earnings` setelah diverifikasi.
- Setoran **hutang** menambah `unpaid_earnings`; peninjau dapat menandainya
  lunas lewat `settle_deposit_payment`.
- Pelunasan menulis audit log `deposit.settle`; pelunasan kedua kali
  mengembalikan `0`.
- Setoran lunas tidak dapat dikembalikan menjadi hutang lewat UPDATE langsung.
- Setoran yang belum diverifikasi belum boleh dilunasi.
- Peninjau tidak dapat menandai lunas setorannya sendiri.
- `pay_payroll` hanya membayar setoran berstatus hutang.
- Anggota tetap hanya melihat baris `earnings_overview` miliknya.

### Fase 10 — Crafting (migrasi 0026)

- Waka dapat membuat resep crafting; Aniki ditolak (butuh `catalog.manage`).
- Barang hasil tidak boleh menjadi bahan resepnya sendiri.
- Permintaan crafting berstatus `menunggu` dan bahan langsung tercadang
  (`crafting_reserved_stock_of`); `available_stock` pada view ikut turun.
- Hasil dihitung dari `output_quantity × batches`.
- Aniki tidak dapat ACC crafting (butuh `orders.review`); Waka tidak dapat
  memproses permintaannya sendiri.
- ACC mengurangi stok bahan (`crafting_withdraw`), menambah stok hasil
  (`crafting_deposit`), dan melepas cadangan.
- Penolakan melepas cadangan tanpa mengubah stok fisik; pemilik dapat
  membatalkan permintaannya.
- Permintaan yang melebihi stok tersedia ditolak.
- Resep, permintaan, dan pergerakan stok menulis audit log.
- Paketan Jamur, Paketan Singkong, dan Paketan Borax memakai satuan `pcs`
  (isi paket kosong); Paketan Tambang tetap `paket` karena punya isi.
- Paketan Tambang adalah paket setoran: 1 paket = 21 Emas + 42 Besi + 56
  Tembaga. Saat diverifikasi, stok yang masuk adalah komponennya, bukan
  paketnya (`is_bundle` pada view stok).

### Fase 11 — Ekspor CSV & Dashboard Statistik

Diuji lewat `npm run test:csv` (tanpa database, helper `src/lib/csv.ts` dijalankan
langsung oleh Node):

- Header dan baris dipisah koma dengan akhir baris CRLF (RFC 4180).
- `null`/`undefined` menjadi sel kosong.
- Koma, kutip ganda, dan baris baru dibungkus kutip ganda; kutip di dalam sel
  di-escape menjadi `""`.
- Nilai berawalan `=`, `+`, `@` diberi apostrof (anti CSV injection).
- Angka negatif (`-1500`, `-0.5`) tetap terbaca sebagai angka, bukan teks.
- Teks berawalan tanda hubung tetap diamankan.
- Response unduhan memakai `text/csv; charset=utf-8`, `Content-Disposition`
  attachment, dan `Cache-Control: no-store`.
- BOM UTF-8 (`EF BB BF`) ada di awal berkas.
- Nama berkas dibersihkan dari karakter asing dan diberi tanggal.

Perilaku yang diverifikasi manual/lewat build:

- `/api/export/[dataset]` menolak dataset asing (404), sesi tidak valid (401),
  dan akun tanpa izin (403).
- Pemegang `orders.review`/`deposits.review`/`payroll.pay` mengekspor seluruh
  data; anggota lain hanya barisnya sendiri.
- Filter halaman aktif (`akun`, `jenis`, `status`, `q`, `kategori`) terbawa ke
  berkas.
- Dashboard menampilkan estimasi nilai stok, hitungan status stok, stok perlu
  perhatian, dan transaksi terbaru hanya untuk pemegang izin terkait.

### Fase 12 — Filter Riwayat & Ambang Stok (migrasi 0030)

Diuji lewat `npm run test:dates` (helper `src/lib/dates.ts` dijalankan langsung
oleh Node):

- Tanggal ISO `YYYY-MM-DD` diterima; spasi di tepi dibuang.
- Nilai kosong (`undefined`, `null`, `""`, spasi) menjadi `undefined`.
- Format asing ditolak: `11-12-2026`, `2026/12/11`, `2026-12`, `20261211`,
  `kemarin`, dan `2026-12-11T00:00:00Z`.
- `startOfDayWib("2026-12-11")` = `2026-12-11T00:00:00+07:00`.
- `endOfDayWib` mencakup `23:59:59.999`.
- Rentang WIB setara UTC yang benar: awal = `2026-12-10T17:00:00.000Z`,
  akhir = `2026-12-11T16:59:59.999Z`.

Diuji lewat `npm run test:db` (migrasi `0030`):

- `min_stock` terisi: Bulu Ayam 3, Pupuk 10, PYTHON 2, Lockpick 2, Bibit jamur 10.
- Paketan Tambang tetap `min_stock = 0`; hanya satu barang berambang 0.
- Status `habis` tetap menang atas `menipis` saat stok 0, sehingga hitungan
  "seluruh stok awal habis" tidak berubah.

Diverifikasi manual terhadap dev server + Supabase nyata:

- `/transactions` menampilkan filter akun, jenis, status, tanggal mulai, tanggal
  akhir, dan pembuat.
- URL bertanggal tidak valid (`dari=bukan-tanggal`) tetap merender halaman.
- Ekspor `transaksi?dari=2026-12-10&sampai=2026-12-10` berisi 2 baris,
  rentang tanpa data 0 baris, dan `pembuat` asing 0 baris.
- `/audit-log` menampilkan filter aksi, entitas, dan tanggal; ekspor
  `audit?entitas=orders` mempersempit 59 baris menjadi 8.

### Fase 13 — Stok dalam Pcs (migrasi 0032–0033)

Diuji lewat `npm run test:stock` (helper `src/lib/stock-core.ts` dijalankan
langsung oleh Node):

- Satuan stok selalu `Pcs`.
- `pack_contents` `"100 Pcs"`, `"100 pcs"`, `"50pcs"`, `" 36 Pcs "` terbaca
  100/100/50/36; nilai kosong atau komposisi seperti `"21 Emas, 42 Besi"`
  menjadi 1.
- `pack_size` tidak valid (0, negatif, NaN, null) jatuh ke 1.
- Nilai proporsional: Rp15.000/paket isi 100 → 100 pcs = 15.000,
  250 pcs = 37.500, 1 pcs = 150; Rp2.000 × 1.500 pcs / 100 = 30.000.
- Satuan pcs: Rp80.000 × 2 = 160.000; Rp1.000 × 3 = 3.000.
- Harga kosong menghasilkan `null`; pembulatan dua desimal
  (Rp15.000 / 16 pcs = 937,5).
- Paket setara boleh pecahan: 250/100 = 2,5; 1/100 = 0,01.
- Nilai stok 5.500 pcs @ Rp15.000/paket isi 100 = Rp825.000.

Diuji lewat `npm run test:db` (migrasi `0032`–`0033`):

- Ambang minimum ikut dikonversi ke pcs: Bulu Ayam 300 (3 paket × 100).
- Restock 500 pcs membuat status `tersedia`; koreksi -490 menjadi 5 pcs →
  `menipis` (ambang 10 pcs).
- `item_stock.pack_size` = 100 dan `physical_stock` = `available_pcs`
  (keduanya pcs) untuk Bulu Ayam.
- Setoran 1.500 pcs × Rp2.000/paket isi 100 = Rp30.000, dan verifikasi
  menambah stok 1.500 pcs (bukan 15).
- Setoran hutang 200 pcs = 2 paket = Rp4.000.
- Setoran tanpa aturan: 3 pcs Pupuk × Rp1.000 = Rp3.000.
- Migrasi `0032` dijalankan ulang tidak melipatgandakan stok (idempoten).

Diuji lewat `npm run test:pcs` — migrasi dihentikan di `0031`, data bergaya
lama diisi, lalu `0032`–`0033` dijalankan:

- Riwayat stok 55 paket menjadi 5.500 pcs.
- Setoran 2 paket menjadi 200 pcs; `unit_price` dan nilai (Rp30.000) tetap.
- Order 2 paket menjadi 200 pcs; harga snapshot dan subtotal (Rp30.000) tetap.
- Target setoran 5 paket → 500 pcs; ambang minimum 3 → 300 pcs.
- View stok: 5.500 pcs, `pack_size` 100, nilai Rp825.000.
- Order baru 250 pcs = 2,5 paket = Rp37.500.
- Setoran baru 250 pcs = 2,5 paket = Rp37.500.

Diverifikasi manual: halaman `/crafting`, `/brankas`, `/order`, `/deposits`,
`/kelola`, `/master`, dan `/persetujuan` merender label **Pcs** tanpa error.

### Fase 14 — Paket Withdraw (migrasi 0034–0035)

Diuji lewat `npm run test:stock` (formula ketersediaan paket):

- Ketersediaan paket = komponen paling langka: PYTHON 3, Magnum 200, Armor 6
  → 3 paket; Magnum tinggal 120 → 2 paket.
- Paket tanpa stok komponen = 0 paket; paket tanpa isi = 0 paket.
- Kebutuhan nol per paket tidak membuat ketersediaan tak terbatas.

Diuji lewat `npm run test:db` (migrasi `0034`–`0035`):

- Tiga paket ada di kategori Prepare, `bundle_kind = 'withdraw'`, bisa dijual.
- `Paketan Tambang` tetap `bundle_kind = 'deposit'`.
- Isi PAKET PYTHON (1/50/2), PAKET SMG MK2 (1/150/2), dan FULL SET (5 komponen).
- Ketiganya bertanda `is_bundle` di view stok.
- Harga paket = jumlah harga komponen: PAKET PYTHON Rp470.000,
  PAKET SMG MK2 Rp325.000 (Magnum dihitung per clip 50 pcs).
- Order paket menyimpan **satu baris** dengan `bundle_item_id` terisi dan
  subtotal = harga paket.
- Cadangan stok tercatat pada komponen (1 / 50 / 2), dan stok tersedia
  komponen ikut turun.
- ACC paket mengurangi stok tiap komponen (bukan paket), mencatat tiga
  pergerakan stok, dan paket tetap tanpa stok fisik.
- Paket ditolak bila salah satu komponen tidak cukup.
- Pembatalan order melepas cadangan komponen.

> Tampilan `/order?tab=withdraw` dan `/kelola` untuk ketiga paket baru perlu
> diperiksa sekali setelah `apply_all.sql` dijalankan di Supabase, karena
> datanya baru ada setelah migrasi `0034`.

> Catatan: PGlite memvalidasi perilaku PostgreSQL, bukan Auth/PostgREST Supabase
> sungguhan. Karena itu ada dua skrip tambahan yang berjalan terhadap proyek
> Supabase nyata (bagian 2 dan 3 di bawah).

## 2. Uji Terhadap Proyek Supabase Nyata

`npm run check:supabase` — memverifikasi konfigurasi dan skema:

- Project URL berformat benar, publishable key & secret key terisi.
- Koneksi Auth (HTTP 200), provider email aktif.
- `ranks` berisi **Aniki, Oyabun, Waka**.
- `permissions` berisi **15** baris.
- `organization_settings.org_name` ada.
- `profiles`, `activity_logs`, dan view `active_member_directory` dapat dibaca.
- `categories`, `items`, `stock_movements`, view `item_stock` dapat dibaca.
- 5 kategori brankas dan 65 barang katalog.
- `orders`, `order_items` dapat dibaca.
- `treasury_accounts`, `treasury_transactions`, view `treasury_overview` dapat dibaca.
- 2 akun saldo (`putih`, `merah`) dengan saldo numerik.
- RPC `is_username_available` merespons boolean.
- Auth Admin API dapat diakses dengan secret key.
- **Paket setoran:** `Paketan Tambang` bertanda `is_bundle`, isinya 21 Emas /
  42 Besi / 56 Tembaga; Paketan Jamur/Singkong/Borax memakai satuan `pcs`.
- **Ikon:** 53 dari 65 barang punya berkas gambar, termasuk 9 ikon baru
  migrasi `0029` (peluru, Alat Peretas, Singkong Mentah, Paketan) dan ikon
  `Peluru .22 Long Rifle` dari migrasi `0036`.
- **Crafting:** tabel `crafting_recipes`, `crafting_recipe_ingredients`,
  `crafting_requests`, `crafting_request_items`, `item_bundle_contents` ada;
  RPC `save_crafting_recipe`, `submit_crafting`, `decide_crafting`,
  `cancel_crafting` terdaftar di PostgREST.
- **Ambang stok:** 61 dari 65 barang punya `min_stock > 0` (Paketan Tambang dan
  tiga paket withdraw sengaja 0 karena stoknya dari komponen).

`npm run check:security` — memakai akun uji sungguhan (JWT user):

| Pemeriksaan | Hasil |
|---|---|
| Aniki ditolak RPC `approve_member` | HTTP 403 |
| Anggota tidak bisa mengubah `status` sendiri | HTTP 403 |
| Anggota tidak bisa menaikkan jabatan ke Oyabun | HTTP 403 |
| Anggota tidak bisa UPDATE `activity_logs` | HTTP 403 |
| **Oyabun** juga tidak bisa UPDATE `activity_logs` | HTTP 403 |
| `activity_logs` tidak bisa dihapus | HTTP 403 |
| Anggota hanya membaca profil sendiri (1 baris) | Lulus |
| Direktori aktif non-sensitif terbaca | 2 anggota aktif |
| Aniki tanpa `audit.read` melihat 0 log | Lulus |
| Aniki tidak bisa mengubah `organization_settings` | Lulus |
| Oyabun membaca semua profil (3 baris) | Lulus |
| Aniki membaca katalog tetapi ditolak `record_stock_movement` | HTTP 403 |
| Aniki ditolak `save_category` dan INSERT `items` langsung | HTTP 403 |
| `stock_movements` tidak bisa UPDATE/DELETE, bahkan oleh Oyabun | HTTP 403 |
| Aniki ditolak `decide_order` dan INSERT `orders` langsung | HTTP 403 |
| Order hanya terlihat oleh pemiliknya; Waka melihat semua | Lulus |
| Aniki membaca treasury tetapi ditolak mencatat transaksi | HTTP 403 |
| Aniki ditolak menyetujui penarikan | HTTP 403 |
| `treasury_transactions` tidak bisa UPDATE/DELETE | HTTP 403 |
| Pengguna ditolak melihat 0 transaksi keuangan | Lulus |
| View saldo memuat Uang Putih & Uang Merah | Lulus |
| Aniki ditolak `save_crafting_recipe` (butuh `catalog.manage`) | HTTP 403 |
| Aniki ditolak `decide_crafting` (butuh `orders.review`) | HTTP 403 |
| Permintaan crafting hanya terlihat pemiliknya; Waka melihat semua | Lulus |
| `crafting_requests` tidak bisa UPDATE/DELETE | HTTP 403 |

## 3. Uji Browser End-to-End

Dijalankan dengan Chromium headless pada `localhost:3000`.

| Skenario | Hasil |
|---|---|
| Login Oyabun → `/dashboard` | Lulus |
| Sidebar Oyabun: Organisasi, Master Data, Audit Log, Pengaturan tampil | Lulus |
| Login Aniki: menu tersebut tidak tampil | Lulus |
| Login Waka: Brankas + Kelola Barang tampil; Organisasi/Master/Audit/Pengaturan tidak | Lulus |
| Aniki buka `/settings`, `/master`, `/audit-log`, `/organization`, `/archives` | Ditolak ke `/no-access` |
| Waka buka `/audit-log` | Ditolak ke `/no-access` |
| Pengguna pending buka `/dashboard`, `/organization`, `/treasury`, `/audit-log` | Dialihkan ke `/pending` |
| Logout dari halaman pending | Kembali ke `/login` |
| Oyabun setujui pendaftaran dengan jabatan Aniki | Lulus, baris hilang dari tab pending |
| Oyabun tolak pendaftaran dengan alasan | Lulus |
| Alasan penolakan tampil di `/pending` | Lulus |
| Audit log memuat persetujuan & penolakan beserta pelaku | Lulus |
| Mobile 390px: tombol menu, drawer, tabel → kartu | Lulus |
| Console error di semua halaman | Tidak ada |

### 3.1 Brankas (Fase 2)

| Skenario | Hasil |
|---|---|
| `/brankas`: ringkasan total 59 barang, 24 kartu per halaman | Lulus |
| `/brankas?kategori=…`: filter kategori Haram menyaring dengan benar | Lulus |
| `/brankas?q=rolex`: pencarian nama barang | Lulus |
| `/kelola`: tab Barang, Kategori, Riwayat Stok | Lulus |
| Restock 50 unit Bulu Ayam dari dialog | Lulus, stok jadi 50 dan status `tersedia` |
| Tambah barang baru (harga 25.000, ambang 5) | Lulus, tersimpan dan tampil |
| Tab Riwayat: menampilkan jenis, jumlah `+50`, pelaku, catatan | Lulus |
| Aniki buka `/kelola` | Ditolak ke `/no-access` |
| Mobile 390px: tab, filter, dan kartu `/kelola` + `/brankas` | Lulus |
| Console error di `/brankas` dan `/kelola` | Tidak ada |

### 3.2 Deposit/Withdraw (Fase 3 & 6)

| Skenario | Hasil |
|---|---|
| Anggota membuka `/order` tab Deposit | Lulus, barang Disnaker/Haram tampil dengan stok pcs |
| Anggota mendeposit barang dari `/order` | Lulus, deposit menunggu verifikasi |
| Anggota membuka `/order` tab Withdraw | Lulus, barang Prepare/Attachment/Alat Rampok tampil |
| Anggota mengajukan withdraw dari `/order` | Lulus, stok tersedia berkurang (tercadang) |
| `/order` tab Riwayat: deposit dan withdraw tampil | Lulus |
| `/brankas`: tidak ada tombol aksi, hanya stok | Lulus |
| Anggota membatalkan permintaan withdraw miliknya | Lulus, cadangan dilepas |
| Waka membuka `/persetujuan` | Lulus, permintaan withdraw tampil |
| Waka ACC permintaan withdraw anggota | Lulus, stok fisik berkurang |
| Waka menolak permintaan withdraw dengan alasan | Lulus, alasan tampil di `/order` |
| Waka menandai permintaan disetujui sebagai selesai | Lulus |
| Permintaan milik Waka sendiri: tombol ACC/Tolak nonaktif | Lulus |
| Istilah: Deposit/Withdraw di `/order`, Setoran Wajib tetap | Lulus |
| Aniki buka `/persetujuan` | Ditolak ke `/no-access` |
| Console error di `/order`, `/brankas`, dan `/persetujuan` | Tidak ada |

### 3.3 Deposit/Withdraw multi barang, bukti, dan dua harga (Fase 6)

| Skenario | Hasil |
|---|---|
| Panel ringkasan, catatan, dan tombol kirim terlihat tanpa menggulir | Lulus (y=350–740 dari 900) |
| Daftar barang punya area gulir sendiri, layout dua kolom | Lulus |
| Barang dengan dua harga menampilkan tombol Uang Putih & Uang Merah | Lulus |
| Pilih Uang Merah: total panel pindah ke "Uang Merah" | Lulus, $300.000 |
| Pilih Uang Putih: total panel pindah ke "Uang Putih" | Lulus, $250.000 |
| Kirim withdraw dengan catatan "Wd prepare perang lawan KKMC" + bukti | Lulus, stok tercadang |
| Riwayat menampilkan catatan dan tautan "Lihat bukti" | Lulus |
| Waka melihat catatan pemohon di `/persetujuan?tab=withdraw` | Lulus |
| Waka melihat pratinjau bukti withdraw | Lulus |
| Total withdraw tidak lagi menampilkan "Belum ditentukan" | Lulus |
| Waka ACC withdraw dengan harga Uang Merah | Lulus, stok fisik berkurang |
| Deposit 2–3 barang sekaligus dengan satu bukti | Lulus, satu batch |
| `/persetujuan?tab=setoran`: satu kartu per batch, catatan & bukti sekali | Lulus |
| Label "2 barang"/"3 barang" dan total gabungan per batch | Lulus |
| Verifikasi massal satu batch (tombol "Verifikasi 3") | Lulus, semua baris terverifikasi |
| Setelah verifikasi, batch pindah ke tab Diverifikasi | Lulus |
| Status pembayaran tampil jelas ("Belum dibayar"/"Sudah dibayar") | Lulus |
| Baris barang dapat diklik untuk memilih (bukan hanya kotak centang) | Lulus |
| Klik kolom jumlah / tombol harga tidak membatalkan pilihan | Lulus |
| Panel pembayaran: pilih Uang Putih/Merah untuk semua barang sekaligus | Lulus |
| Panel pembayaran: status Lunas / Hutang tersimpan di order | Lulus (RPC `create_order` + `settle_order_payment`) |
| Waka menandai hutang menjadi lunas setelah withdraw disetujui | Lulus, audit log `order.payment.settled` |
| Anggota tidak bisa menandai pembayaran lunas | Ditolak RPC |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.4 Arsip & Pengumuman (Fase 7)

| Skenario | Hasil |
|---|---|
| Waka menerbitkan pengumuman (judul + isi) | Lulus, audit `announcement.create` |
| Waka menyematkan pengumuman | Lulus, tampil paling atas |
| Waka mengubah pengumuman | Lulus, audit `announcement.update` |
| Waka menghapus pengumuman | Lulus, audit `announcement.delete` |
| Judul terlalu pendek ditolak | Ditolak RPC |
| Aniki tidak bisa menerbitkan/menghapus pengumuman | Ditolak RPC |
| Anggota aktif membaca pengumuman; akun pending tidak | Lulus |
| Dashboard menampilkan 3 pengumuman teratas + tautan "Lihat semua" | Lulus |
| Waka mengunggah dokumen arsip ke bucket privat | Lulus |
| Berkas di luar folder pengunggah ditolak | Ditolak RPC |
| Kategori arsip asing ditolak | Ditolak RPC |
| Berkas > 20 MB ditolak | Ditolak RPC |
| Aniki tanpa `archives.manage` dialihkan ke `/no-access` | Lulus |
| Hapus arsip mengembalikan jalur berkas untuk dibersihkan | Lulus |
| Mobile 390px `/announcements` dan `/archives` tanpa geser horizontal | Lulus, `scrollWidth=390` |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.5 Master Data & Pengaturan (Fase 8)

| Skenario | Hasil |
|---|---|
| `/master` tab Ringkasan: kartu barang aktif, aturan setoran, harga belum lengkap, tanpa gambar | Lulus (59 barang, 1 aturan, 33 harga kurang, 15 tanpa gambar) |
| Panel "Perlu dilengkapi" memisah harga putih/merah/setor | Lulus |
| Tab Aturan Setoran: tabel aturan + tombol "Aturan baru" | Lulus |
| Tab Referensi: matriks jabatan × izin (3 × 15) | Lulus, Oyabun ditandai selalu penuh |
| `/settings`: form nama, tagline, logo, kontak Discord | Lulus |
| Sidebar/footer memakai nama organisasi dari database | Lulus |
| Simpan pengaturan memberi umpan balik jelas | Lulus |
| Mobile 390px `/master` (3 tab) dan `/settings` | Lulus, `scrollWidth=390` |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.6 Status pembayaran setoran

| Skenario | Hasil |
|---|---|
| Panel **Pembayaran** muncul di `/order` tab Deposit | Lulus |
| Pilihan Lunas/Hutang ada dan **Hutang** jadi bawaan deposit | Lulus |
| Keterangan berubah saat memilih Lunas ("tidak masuk antrean Pendapatan") | Lulus |
| Dialog **Lapor** di `/deposits` punya pilihan pembayaran nilai | Lulus |
| Riwayat setoran menyebut `· lunas` / `· hutang` | Lulus |
| Badge Lunas/Hutang tampil di `/persetujuan?tab=setoran` | Lulus |
| Tombol **Tandai lunas** muncul untuk setoran hutang terverifikasi | Lulus |
| Dialog konfirmasi pelunasan terbuka dan memberi umpan balik | Lulus (DB live belum dimigrasi → pesan "jalankan apply_all.sql") |
| Mobile 390px `/order?tab=deposit` dan `/deposits` | Lulus, `scrollWidth=390` |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.7 Pemulihan kata sandi

Diuji dengan **tautan email asli** dari Supabase (`admin/generate_link`,
`type=recovery`), bukan token buatan sendiri. Fragmen `#access_token` inilah
yang benar-benar dikirim Supabase ke peramban.

| Skenario | Hasil |
|---|---|
| `/atur-ulang-sandi` tanpa sesi dialihkan ke `/lupa-sandi` | Lulus |
| Permintaan tautan menjawab pesan umum (tidak membocorkan email terdaftar) | Lulus |
| Klik tautan email mendarat di `/atur-ulang-sandi` (produksi) | Lulus |
| Form atur ulang sandi tampil (bukan halaman kosong) | Lulus |
| Kata sandi < 8 karakter ditolak sebelum dikirim | Lulus |
| Simpan sandi baru mengarahkan ke `/login?pesan=sandi` dengan banner sukses | Lulus |
| Login memakai kata sandi baru berhasil (Oyabun, Aniki aktif) | Lulus |
| Akun ditolak yang login setelah ganti sandi tetap ke `/pending` | Lulus |
| Kata sandi lama tidak berlaku lagi setelah diganti | Lulus |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.8 Produksi Vercel

Dijalankan terhadap `https://jigokubara-gumi.vercel.app` memakai akun uji nyata.

| Skenario | Hasil |
|---|---|
| Halaman publik `/`, `/login`, `/register`, `/lupa-sandi` | Lulus, HTTP 200 |
| Login Oyabun di produksi | Lulus, masuk `/dashboard` |
| 12 halaman internal (`/dashboard` … `/treasury`) | Lulus, HTTP 200, tanpa geser horizontal |
| Mobile 390px `/dashboard` dan `/order` | Lulus, `scrollWidth=390` |
| Ekspor CSV `/api/export/transaksi` | Lulus, BOM UTF-8, HTTP 200 |
| Respons HTTP ≥ 400 selama alur | Tidak ada |
| Console error selama alur | Tidak ada |

### 3.9 Kinerja & hak akses per peran

Diukur dari dalam fungsi Vercel (region `sin1`) dan dari peramban.

| Skenario | Hasil |
|---|---|
| Region fungsi | `hnd1` (Tokyo), terverifikasi lewat `vercel inspect` |
| Region Supabase | `ap-northeast-1` (Tokyo) — sama dengan fungsi |
| Biaya satu kueri Supabase | 21–37 ms; 5 kueri paralel = 50–80 ms |
| Endpoint tanpa database (`auth/v1/health`) | 16–19 ms saat koneksi hangat |
| Waktu server `/dashboard` sebelum optimasi | 3.400–6.300 ms |
| Waktu server setelah optimasi | **354–514 ms** (rata-rata 425 ms) |
| Oyabun membuka `/organization`, `/settings`, `/master`, `/audit-log`, `/treasury`, `/kelola` | Lulus |
| Waka membuka `/order`, `/brankas`, `/deposits`, `/payroll`, `/persetujuan`, `/crafting` | Lulus |
| Waka ditolak di `/organization`, `/settings`, `/master`, `/audit-log` | Lulus, ke `/no-access` |
| Aniki ditolak di `/organization`, `/settings`, `/master`, `/audit-log`, `/persetujuan` | Lulus, ke `/no-access` |
| Console error selama uji peran | Tidak ada |

---

## 4. Checklist Manual di Supabase

### 2.1 Registrasi & pending

- [ ] Daftar akun baru di `/register`. Jika konfirmasi email aktif, terima pesan
      "cek email"; jika tidak, langsung ke `/pending`.
- [ ] Sebagai pengguna pending, buka `/dashboard`, `/organization`,
      `/treasury`, `/audit-log` lewat URL langsung → selalu dialihkan ke
      `/pending`.
- [ ] Halaman `/pending` menampilkan nama IC, username, email, tanggal daftar,
      status **Menunggu**, dan tombol keluar.
- [ ] Logout lalu login sebelum disetujui → tetap ke `/pending`.

### 2.2 Bootstrap Oyabun

- [ ] Jalankan `supabase/bootstrap_oyabun.sql` dengan email akun uji.
- [ ] Logout/login → masuk ke `/dashboard`; sidebar menampilkan **Oyabun**.
- [ ] Buka `/audit-log` → ada baris `bootstrap.oyabun` dengan pelaku
      "Sistem / Bootstrap".

### 2.3 Persetujuan anggota (Oyabun)

- [ ] `/organization` → tab **Pendaftaran Menunggu** menampilkan akun pending.
- [ ] **Setujui** dengan jabatan Aniki → akun pindah ke tab Anggota, status
      Aktif, rank Aniki.
- [ ] Akun tersebut login → masuk dashboard, menu Treasury/Inventory terlihat,
      menu Organization/Master/Settings/Audit tidak terlihat.
- [ ] **Tolak** akun pending dengan alasan → akun login melihat alasan di
      `/pending`.
- [ ] `/audit-log` menampilkan `member.approve` / `member.reject` beserta
      before/after.
- [ ] Cari/filter/paginasi tab Anggota berfungsi.
- [ ] Ubah jabatan Aniki → Oyabun dan status Aktif → Ditangguhkan. Pengguna
      tersebut langsung ke `/pending` saat membuka halaman internal.

### 2.4 Aniki & anggota biasa

- [ ] Login sebagai Aniki: `/settings`, `/master`, `/audit-log`,
      `/organization` lewat URL langsung → ditolak di server (`/no-access` atau
      tanpa menu; `/organization` hanya bila diberi `members.manage`).
- [ ] Login sebagai anggota aktif tanpa rank: `/treasury` dan `/transactions`
      → ditolak; dashboard/inventaris/order/setoran/pendapatan/pengumuman →
      dapat dibuka.
- [ ] Menu hanya menampilkan halaman yang diizinkan.
- [ ] `/ringkasan` menampilkan pendapatan belum dibayar, sudah dibayar, jumlah
      setoran menunggu, hutang withdraw, dan saldo bersih — hanya milik akun yang
      login. Menu **Ringkasan Saya** tampil untuk semua anggota aktif.
- [ ] Withdraw `hutang` yang masih `menunggu` hanya muncul sebagai "menunggu"
      dan belum masuk total hutang.
- [ ] `/ringkasan-keuangan` (Waka/Oyabun): setoran belum dibayar dikelompokkan
      per anggota dan hutang withdraw tampil per order, masing-masing dengan
      tombol **Tandai lunas**. Aniki ditolak ke `/no-access`.
- [ ] Sub-tab **Hutang** di `/persetujuan?tab=withdraw` hanya menampilkan order
      disetujui/selesai berstatus hutang; sub-tab **Hutang** di
      `?tab=setoran` hanya setoran terverifikasi yang belum dibayar.

### 2.5 Uji RPC langsung (bukan UI)

Jalankan di Supabase SQL Editor. Ganti UUID.

```sql
-- Ambil UUID untuk pengujian
select id, email from auth.users;
select id, name from public.ranks;
select id, username, status from public.profiles;

-- 1) Aniki mencoba menyetujui anggota -> harus GAGAL "Hanya Oyabun"
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<UUID_ANIKI>', 'role', 'authenticated')::text,
  false
);
set role authenticated;

select public.approve_member(
  '<UUID_PENDING>',
  (select id from public.ranks where name = 'Aniki')
);

reset role;
```

```sql
-- 2) Anggota mengubah status/rank sendiri -> harus GAGAL
select set_config(
  'request.jwt.claims',
  json_build_object('sub', '<UUID_ANGGOTA>', 'role', 'authenticated')::text,
  false
);
set role authenticated;

update public.profiles
set status = 'suspended'
where id = '<UUID_ANGGOTA>';

update public.profiles
set rank_id = (select id from public.ranks where name = 'Oyabun')
where id = '<UUID_ANGGOTA>';

reset role;
```

```sql
-- 3) Audit log tidak dapat diubah/dihapus -> harus GAGAL
update public.activity_logs set action = 'tampered';
delete from public.activity_logs;
truncate public.activity_logs;
```

```sql
-- 4) Service role / admin pun tidak bisa mengubah log
-- (trigger tetap berjalan)
```

Jika `set role authenticated` ditolak oleh SQL Editor, gunakan koneksi Postgres
langsung atau uji lewat klien Supabase dengan JWT Aniki.

### 2.6 Bundle & keamanan

```powershell
npm run build
Select-String -Path .next\static\**\*.js -Pattern "SUPABASE_SERVICE_ROLE_KEY","service_role"
```

Tidak boleh ada hasil. Pastikan juga:
- [ ] `.env.local` tidak ter-commit.
- [ ] Service role key hanya ada di environment server Vercel.
- [ ] Redirect URL production sudah ditambahkan di Supabase.
- [ ] RLS aktif pada keenam tabel + view direktori.
- [ ] `/auth-error` muncul saat profil tidak dapat dibaca (mis. hapus profil
      sementara di database, lalu buka dashboard → akses ditolak, bukan error
      mentah).

### 2.7 Responsif & bahasa

- [ ] Desktop: sidebar kiri, logo, info pengguna + jabatan, tombol keluar.
- [ ] Ponsel (≤ 640px): header + tombol menu, drawer navigasi berfungsi; tabel
      organisation/audit berubah menjadi kartu.
- [ ] Semua label, pesan validasi, toast, dan status berbahasa Indonesia.
- [ ] Kontras teks nyaman dibaca (latar gelap, teks terang, aksen emas).
- [ ] Tidak ada tombol toggle tema (dark mode saja).

---

## 5. Uji Rate Limit

- [ ] Lakukan 5 login gagal berturut-turut untuk email yang sama → percobaan
      keenam menampilkan pesan tunggu ±15 menit.
- [ ] Lakukan 6 registrasi dari IP yang sama dalam satu jam → permintaan
      berikutnya ditolak.
- [ ] Lakukan 4 permintaan atur ulang sandi untuk email yang sama dalam satu
      jam → permintaan keempat ditolak ("Coba lagi dalam … menit").
- [ ] Catat bahwa batas ini in-memory per instance (bukan rate limit
      terdistribusi).

---

## 6. Perintah Cepat

```bash
npm run lint
npm run typecheck
npm run build
npm run test:db
npm run check:supabase
npm run check:security
```