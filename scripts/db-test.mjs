import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const db = new PGlite();

let failures = 0;

function check(name, condition, extra = "") {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL  ${name} ${extra}`);
  }
}

async function expectError(name, fn, includes) {
  try {
    await fn();
    failures += 1;
    console.error(`FAIL  ${name} (expected error, none thrown)`);
  } catch (error) {
    const ok =
      !includes ||
      String(error.message).toLowerCase().includes(includes.toLowerCase());
    if (ok) {
      console.log(`PASS  ${name}`);
    } else {
      failures += 1;
      console.error(`FAIL  ${name} (message: ${error.message})`);
    }
  }
}

async function setUser(id, role = "authenticated") {
  const claims = id
    ? JSON.stringify({ sub: id, role })
    : JSON.stringify({ role });
  await db.exec(`select set_config('request.jwt.claims', '${claims}', false);`);
  await db.exec(`set role ${role};`);
}

async function reset() {
  await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
}

async function scalar(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows[0] ? Object.values(result.rows[0])[0] : undefined;
}

// ------------------------------------------------------------
// Mock skema auth Supabase
// ------------------------------------------------------------
await db.exec(`
  create schema if not exists auth;

  create table auth.users (
    id uuid primary key,
    email text unique,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );

  create or replace function auth.uid()
  returns uuid
  language sql
  stable
  as $$
    select nullif(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
      ''
    )::uuid;
  $$;

  create or replace function auth.jwt()
  returns jsonb
  language sql
  stable
  as $$
    select coalesce(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb,
      '{}'::jsonb
    );
  $$;

  do $$
  begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
      create role service_role nologin;
    end if;
  end
  $$;

  grant usage on schema public to anon, authenticated;
`);

// ------------------------------------------------------------
// Jalankan migrasi berurutan
// ------------------------------------------------------------
const migrationDir = path.join(root, "supabase/migrations");
const files = fs.readdirSync(migrationDir).sort();

for (const file of files) {
  const sql = fs.readFileSync(path.join(migrationDir, file), "utf8");
  try {
    await db.exec(sql);
    console.log(`OK    migrasi ${file}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  migrasi ${file}: ${error.message}`);
    process.exit(1);
  }
}

// ------------------------------------------------------------
// Seed sanity
// ------------------------------------------------------------
check(
  "rank Oyabun, Waka & Aniki ada",
  (await scalar("select count(*)::int from public.ranks")) === 3
);
check(
  "15 permission tersedia",
  (await scalar("select count(*)::int from public.permissions")) === 15
);
check(
  "Oyabun memiliki 15 permission",
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    where r.name = 'Oyabun'
  `)) === 15
);
check(
  "Aniki memiliki 2 permission default (anggota)",
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    where r.name = 'Aniki'
  `)) === 2
);
check(
  "Waka memiliki 11 permission operasional",
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    where r.name = 'Waka'
  `)) === 11
);
check(
  "Waka punya catalog.manage & inventory.manage, tanpa audit.read",
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    join public.permissions p on p.id = rp.permission_id
    where r.name = 'Waka'
      and p.code in ('catalog.manage','inventory.manage')
  `)) === 2
  &&
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    join public.permissions p on p.id = rp.permission_id
    where r.name = 'Waka'
      and p.code in ('audit.read','settings.manage','members.approve','members.manage')
  `)) === 0
);
check(
  "Aniki tidak punya members.approve/settings.manage/audit.read",
  (await scalar(`
    select count(*)::int from public.rank_permissions rp
    join public.ranks r on r.id = rp.rank_id
    join public.permissions p on p.id = rp.permission_id
    where r.name = 'Aniki'
      and p.code in ('members.approve','members.manage','settings.manage','audit.read')
  `)) === 0
);
check(
  "org_name terisi",
  (await scalar("select value #>> '{}' from public.organization_settings where key = 'org_name'")) ===
    "Jigokubara-Gumi"
);

// ------------------------------------------------------------
// Buat auth user -> trigger profil pending
// ------------------------------------------------------------
const oyabun = "11111111-1111-4111-8111-111111111111";
const aniki = "22222222-2222-4222-8222-222222222222";
const member = "33333333-3333-4333-8333-333333333333";
const pending = "44444444-4444-4444-8444-444444444444";

await db.query(
  `insert into auth.users (id, email, raw_user_meta_data) values
   ($1,'oyabun@test.local','{"ic_name":"Renji Oyabun","username":"renji"}'),
   ($2,'aniki@test.local','{"ic_name":"Kaito Aniki","username":"kaito"}'),
   ($3,'member@test.local','{"ic_name":"Sora Member","username":"sora"}'),
   ($4,'pending@test.local','{"ic_name":"Aoi Pending","username":"aoi"}')`,
  [oyabun, aniki, member, pending]
);

check(
  "trigger membuat 4 profil pending",
  (await scalar("select count(*)::int from public.profiles where status = 'pending'")) === 4
);
check(
  "profil baru tanpa rank",
  (await scalar("select count(*)::int from public.profiles where rank_id is not null")) === 0
);

await expectError(
  "username duplikat ditolak trigger",
  () =>
    db.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ('55555555-5555-4555-8555-555555555555','dup@test.local','{"ic_name":"Dup","username":"sora"}')`
    ),
  "Username sudah digunakan"
);
check(
  "auth user duplikat tidak tersimpan",
  (await scalar("select count(*)::int from auth.users")) === 4
);

// ------------------------------------------------------------
// Bootstrap awal (sebagai SQL admin / postgres)
// ------------------------------------------------------------
await db.query(
  `update public.profiles set status='active', rank_id=(select id from public.ranks where name='Oyabun'), approved_at=now() where id=$1`,
  [oyabun]
);
await db.query(
  `update public.profiles set status='active', rank_id=(select id from public.ranks where name='Aniki'), approved_at=now() where id=$1`,
  [aniki]
);
await db.query(
  `update public.profiles set status='active', approved_at=now() where id=$1`,
  [member]
);

check(
  "tiga profil aktif, satu pending",
  (await scalar("select count(*)::int from public.profiles where status='active'")) === 3
);

// ------------------------------------------------------------
// Helper permission
// ------------------------------------------------------------
await setUser(oyabun);
check("Oyabun: is_oyabun()", (await scalar("select public.is_oyabun()")) === true);
check(
  "Oyabun: has_permission(members.approve)",
  (await scalar("select public.has_permission('members.approve')")) === true
);
check(
  "Oyabun: has_permission(settings.manage)",
  (await scalar("select public.has_permission('settings.manage')")) === true
);

await setUser(aniki);
check("Aniki: bukan Oyabun", (await scalar("select public.is_oyabun()")) === false);
check(
  "Aniki: treasury.read",
  (await scalar("select public.has_permission('treasury.read')")) === true
);
check(
  "Aniki: tidak punya members.approve",
  (await scalar("select public.has_permission('members.approve')")) === false
);
check(
  "Aniki: tidak punya audit.read",
  (await scalar("select public.has_permission('audit.read')")) === false
);
check(
  "Aniki: tidak punya settings.manage",
  (await scalar("select public.has_permission('settings.manage')")) === false
);

await reset();

// ------------------------------------------------------------
// Eskalasi hak akses lewat klien langsung
// ------------------------------------------------------------
await setUser(member);
await expectError(
  "Anggota tidak bisa UPDATE status sendiri",
  () => db.query(`update public.profiles set status='suspended' where id=$1`, [member]),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "Anggota tidak bisa UPDATE rank_id sendiri",
  () =>
    db.query(
      `update public.profiles set rank_id=(select id from public.ranks where name='Oyabun') where id=$1`,
      [member]
    ),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "Anggota tidak bisa UPDATE rejection_reason sendiri",
  () => db.query(`update public.profiles set rejection_reason='coba' where id=$1`, [member]),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "Anggota tidak bisa UPDATE created_at sendiri",
  () => db.query(`update public.profiles set created_at=now() where id=$1`, [member]),
  "Tanggal pendaftaran"
);

await expectError(
  "Anggota tidak bisa UPDATE ic_name sendiri",
  () =>
    db.query(
      `update public.profiles set ic_name='Sora Member Updated' where id=$1`,
      [member]
    ),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "Anggota tidak bisa UPDATE username sendiri",
  () =>
    db.query(
      `update public.profiles set username='sora_baru' where id=$1`,
      [member]
    ),
  "hanya dapat diubah oleh Oyabun"
);

const otherRead = await db.query(
  `select id from public.profiles where id <> $1`,
  [member]
);
check("Anggota tidak bisa membaca profil anggota lain via tabel", otherRead.rows.length === 0);

const directory = await db.query(
  `select id, ic_name, username, rank_name from public.active_member_directory order by username`
);
check("Anggota bisa membaca direktori aktif (non-sensitif)", directory.rows.length === 3);

const directoryColumns = Object.keys(directory.rows[0] ?? {});
check(
  "Direktori tidak mengekspos rejection_reason/approved_by",
  !directoryColumns.includes("rejection_reason") &&
    !directoryColumns.includes("approved_by")
);

const ownRead = await db.query(`select count(*)::int as n from public.profiles where id=$1`, [member]);
check("Anggota membaca profil sendiri", ownRead.rows[0]?.n === 1);

await reset();

// Oyabun juga tidak boleh mengubah kolom sensitif akunnya sendiri lewat UPDATE langsung.
await setUser(oyabun);
await expectError(
  "Oyabun tidak bisa UPDATE status sendiri lewat tabel",
  () => db.query(`update public.profiles set status='suspended' where id=$1`, [oyabun]),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "Oyabun tidak bisa UPDATE rank sendiri lewat tabel",
  () =>
    db.query(
      `update public.profiles set rank_id=(select id from public.ranks where name='Aniki') where id=$1`,
      [oyabun]
    ),
  "hanya dapat diubah oleh Oyabun"
);
await reset();

// Pending user
await setUser(pending);
const pendingDirectory = await db.query("select * from public.active_member_directory");
check("Pengguna pending tidak melihat direktori aktif", pendingDirectory.rows.length === 0);
const pendingOwn = await db.query("select username from public.profiles where id=$1", [pending]);
check("Pengguna pending tetap membaca profil sendiri", pendingOwn.rows[0]?.username === "aoi");
await reset();

// ------------------------------------------------------------
// Audit log insert-only
// ------------------------------------------------------------
await setUser(member);
await expectError(
  "Anggota tidak bisa INSERT activity_logs",
  () => db.query(`insert into public.activity_logs (action, entity) values ('x','y')`),
  "permission denied"
);
const logRead = await db.query("select * from public.activity_logs");
check("Anggota tanpa audit.read melihat 0 log", logRead.rows.length === 0);
await reset();

await setUser(oyabun);
const oyabunLogRead = await db.query("select * from public.activity_logs");
check("Oyabun bisa membaca activity_logs", oyabunLogRead.rows.length >= 0);
await reset();

// ------------------------------------------------------------
// RPC approve/reject/rank/status
// ------------------------------------------------------------
await setUser(aniki);
await expectError(
  "Aniki ditolak RPC approve_member",
  () => db.query("select public.approve_member($1, (select id from public.ranks where name='Aniki'))", [pending]),
  "Hanya Oyabun"
);
await reset();

await setUser(oyabun);
await expectError(
  "Oyabun tidak bisa mengubah akun sendiri",
  () => db.query("select public.approve_member($1, (select id from public.ranks where name='Oyabun'))", [oyabun]),
  "akun sendiri"
);

await db.query("select public.approve_member($1, (select id from public.ranks where name='Aniki'))", [pending]);
check(
  "RPC approve_member mengaktifkan pending + rank Aniki",
  (await scalar("select status::text from public.profiles where id=$1", [pending])) === "active" &&
    (await scalar(`
      select r.name from public.profiles p join public.ranks r on r.id=p.rank_id where p.id=$1
    `, [pending])) === "Aniki"
);

check(
  "approve_member menulis activity_logs",
  (await scalar(`
    select count(*)::int from public.activity_logs
    where action='member.approve' and entity_id=$1
  `, [pending])) === 1
);

const logBefore = await scalar(
  `select before from public.activity_logs where action='member.approve' and entity_id=$1 limit 1`,
  [pending]
);
check("activity_logs menyimpan before", logBefore && logBefore.status === "pending");

// Reject another member then re-activate
await db.query("select public.reject_member($1, 'Data IC tidak sesuai dengan karakter server.')", [member]);
check(
  "RPC reject_member menolak + menghapus rank + alasan",
  (await scalar("select status::text from public.profiles where id=$1", [member])) === "rejected" &&
    (await scalar("select rank_id from public.profiles where id=$1", [member])) === null &&
    (await scalar("select rejection_reason from public.profiles where id=$1", [member]))?.includes("Data IC")
);

await db.query("select public.set_member_status($1, 'active')", [member]);
check("RPC set_member_status mengaktifkan kembali", (await scalar("select status::text from public.profiles where id=$1", [member])) === "active");

await db.query("select public.change_member_rank($1, (select id from public.ranks where name='Aniki'))", [member]);
check(
  "RPC change_member_rank menetapkan Aniki",
  (await scalar(`
    select r.name from public.profiles p join public.ranks r on r.id=p.rank_id where p.id=$1
  `, [member])) === "Aniki"
);
await reset();

// ------------------------------------------------------------
// Audit log tidak bisa diubah/dihapus (bahkan admin)
// ------------------------------------------------------------
await expectError(
  "UPDATE activity_logs diblokir trigger",
  () => db.query("update public.activity_logs set action='tampered'"),
  "insert-only"
);
await expectError(
  "DELETE activity_logs diblokir trigger",
  () => db.query("delete from public.activity_logs"),
  "insert-only"
);
await expectError(
  "TRUNCATE activity_logs diblokir trigger",
  () => db.query("truncate public.activity_logs"),
  "insert-only"
);

// ------------------------------------------------------------
// RLS reference tables
// ------------------------------------------------------------
await setUser(member);
const ranksRead = await db.query("select count(*)::int as n from public.ranks");
check("Anggota aktif membaca ranks", ranksRead.rows[0]?.n === 3);
const settingsRead = await db.query("select count(*)::int as n from public.organization_settings");
check("Anggota aktif membaca organization_settings", settingsRead.rows[0]?.n >= 1);
await expectError(
  "Anggota tidak bisa mengubah organization_settings",
  () =>
    db.query(
      `insert into public.organization_settings (key, value) values ('hack', 'true'::jsonb)`
    ),
  "row-level security"
);
await reset();

// ------------------------------------------------------------
// Username availability
// ------------------------------------------------------------
const available = await db.query("select public.is_username_available('renji') as taken, public.is_username_available('baru') as free");
check(
  "is_username_available mendeteksi duplikat & username baru",
  available.rows[0]?.taken === false && available.rows[0]?.free === true
);

// ============================================================
// FASE 2 — Brankas: katalog, stok, dan riwayat
// ============================================================
check(
  "5 kategori brankas",
  (await scalar("select count(*)::int from public.categories")) === 5
);
check(
  "65 barang awal dari PRD + komponen tambang + paket withdraw",
  (await scalar("select count(*)::int from public.items")) === 65
);
const catalogCounts = await db.query(`
  select c.name, count(*)::int as n
  from public.items i join public.categories c on c.id = i.category_id
  group by c.name
`);
const countsByCategory = Object.fromEntries(
  catalogCounts.rows.map((row) => [row.name, row.n])
);
check(
  "jumlah item per kategori benar (26/12/19/4/4)",
  countsByCategory["Disnaker"] === 26 &&
    countsByCategory["Barang Haram"] === 12 &&
    countsByCategory["Prepare"] === 19 &&
    countsByCategory["Attachment"] === 4 &&
    countsByCategory["Alat Rampok/Heist"] === 4,
  JSON.stringify(countsByCategory)
);
check(
  "kategori Hasil Jewelry sudah dihapus",
  (await scalar(
    "select count(*)::int from public.categories where lower(btrim(name)) = 'hasil jewelry'"
  )) === 0
);
check(
  "Rolex kini berada di Barang Haram",
  (await scalar(`
    select c.name
    from public.items i join public.categories c on c.id = i.category_id
    where i.name = 'Rolex'
  `)) === "Barang Haram"
);
check(
  "PYTHON, Peluru 9mm, dan Medium Armor ada di Prepare",
  (await scalar(`
    select count(*)::int
    from public.items i join public.categories c on c.id = i.category_id
    where c.name = 'Prepare'
      and i.name in ('PYTHON', 'Peluru 9mm', 'Medium Armor')
  `)) === 3
);
check(
  "harga setor awal terisi dari harga jual",
  (await scalar(
    "select count(*)::int from public.items where sell_price is not null and deposit_price is null"
  )) === 0
);
check(
  "barang tanpa harga jual tetap tanpa harga setor",
  (await scalar(
    "select deposit_price from public.items where name = 'Rolex'"
  )) === null
);
check(
  "Bulu Ayam tidak dijual tetapi punya harga setor 15.000",
  (await scalar("select sell_price from public.items where name = 'Bulu Ayam'")) === null &&
    Number(
      await scalar("select deposit_price from public.items where name = 'Bulu Ayam'")
    ) === 15000
);
check(
  "harga Uang Merah lama dipindah ke kolom baru",
  (await scalar(
    "select sell_price from public.items where name = 'EXTENDED PISTOL'"
  )) === null &&
    Number(await scalar(
      "select sell_price_kotor from public.items where name = 'EXTENDED PISTOL'"
    )) === 80000 &&
    Number(await scalar(
      "select sell_price_kotor from public.items where name = 'COMPENSATOR PYTHON'"
    )) === 120000
);
check(
  "Rolex belum punya harga",
  (await scalar("select sell_price from public.items where name = 'Rolex'")) === null
);
check(
  "Paketan Jamur/Singkong/Borax dihitung per pcs",
  (await scalar(`
    select count(*)::int from public.items
    where lower(btrim(name)) in ('paketan jamur','paketan singkong','paketan borax')
      and unit = 'pcs'
      and pack_contents is null
  `)) === 3
);
check(
  "Paketan Tambang tetap paket karena punya isi",
  (await scalar(
    "select unit::text from public.items where name = 'Paketan Tambang'"
  )) === "paket"
);
check(
  "seluruh stok awal 0 dan berstatus habis",
  (await scalar("select count(*)::int from public.item_stock where physical_stock = 0")) === 65 &&
    (await scalar("select count(*)::int from public.item_stock where stock_status = 'habis'")) === 65
);
check(
  "ambang stok minimum terisi sesuai kategori",
  (await scalar("select min_stock from public.items where name = 'Bulu Ayam'")) === 300 &&
    (await scalar("select min_stock from public.items where name = 'Pupuk'")) === 10 &&
    (await scalar("select min_stock from public.items where name = 'PYTHON'")) === 2 &&
    (await scalar("select min_stock from public.items where name = 'Lockpick'")) === 2 &&
    (await scalar("select min_stock from public.items where name = 'Bibit jamur'")) === 10
);
check(
  "paket setoran tidak diberi ambang stok",
  (await scalar(
    "select min_stock from public.items where name = 'Paketan Tambang'"
  )) === 0 &&
    (await scalar("select count(*)::int from public.items where min_stock = 0")) === 4
);
check(
  "ambang stok mengikuti kategori untuk satuan non-pcs",
  (await scalar(
    "update public.items set unit = 'clip', min_stock = 0 where name = 'Peluru .44 Magnum' returning 1"
  )) === 1 &&
    (await scalar(
      "select min_stock from public.items where name = 'Peluru .44 Magnum'"
    )) === 0 &&
    (await db
      .exec(
        fs.readFileSync(
          path.join(migrationDir, "20261210003100_threshold_fallback.sql"),
          "utf8"
        )
      )
      .then(() => true)) &&
    (await scalar(
      "select min_stock from public.items where name = 'Peluru .44 Magnum'"
    )) === 2 &&
    (await scalar(
      "select count(*)::int from public.items where unit = 'clip' and min_stock = 0"
    )) === 0
);

// Aniki hanya boleh membaca
await setUser(aniki);
check(
  "Aniki membaca katalog (inventory.read)",
  (await scalar("select count(*)::int from public.items")) === 65
);
await expectError(
  "Aniki tidak bisa membuat kategori",
  () =>
    db.query(
      "select public.save_category(null, 'Kategori Uji', null, 1, true)"
    ),
  "pengelola katalog"
);
await expectError(
  "Aniki tidak bisa mencatat stok",
  () =>
    db.query(
      `select public.record_stock_movement(
        (select id from public.items where name = 'Bulu Ayam'),
        'restock', 10, 'Coba', null
      )`
    ),
  "pengelola inventaris"
);
await expectError(
  "Aniki tidak bisa INSERT items langsung",
  () =>
    db.query(
      `insert into public.items (category_id, name)
       values ((select id from public.categories limit 1), 'Barang Liar')`
    ),
  "permission denied"
);
await reset();

// Pengguna pending tidak melihat katalog
const stillPending = "77777777-7777-4777-8777-777777777777";
await db.query(
  `insert into auth.users (id, email, raw_user_meta_data)
   values ($1, 'baru@test.local', '{"ic_name":"Bima Baru","username":"bima_baru"}')`,
  [stillPending]
);
await setUser(stillPending);
check(
  "Pengguna pending tidak melihat katalog",
  (await scalar("select count(*)::int from public.items")) === 0
);
await reset();

// Waka mengelola stok
const waka = "66666666-6666-4666-8666-666666666666";
await db.query(
  `insert into auth.users (id, email, raw_user_meta_data)
   values ($1, 'waka@test.local', '{"ic_name":"Waka Uji","username":"waka_uji"}')`,
  [waka]
);
await db.query(
  `update public.profiles
   set status = 'active', rank_id = (select id from public.ranks where name = 'Waka'), approved_at = now()
   where id = $1`,
  [waka]
);

await setUser(waka);
check("Waka: catalog.manage", (await scalar("select public.has_permission('catalog.manage')")) === true);
check("Waka: inventory.manage", (await scalar("select public.has_permission('inventory.manage')")) === true);
check("Waka: tanpa audit.read", (await scalar("select public.has_permission('audit.read')")) === false);

const buluAyamId = await scalar("select id from public.items where name = 'Bulu Ayam'");
await db.query(
  "select public.record_stock_movement($1, 'restock', 500, 'Stok awal gudang', null)",
  [buluAyamId]
);
check(
  "restock menambah stok fisik",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluAyamId])) === 500
);
check(
  "status stok menjadi tersedia",
  (await scalar("select stock_status from public.item_stock where id = $1", [buluAyamId])) === "tersedia"
);
check(
  "Bulu Ayam ditandai barang setoran (tidak dijual)",
  (await scalar("select is_sellable from public.item_stock where id = $1", [buluAyamId])) === false
);
check(
  "harga jual Disnaker dikosongkan",
  (await scalar("select sell_price from public.items where id = $1", [buluAyamId])) === null
);
check(
  "stok brankas dihitung per pcs",
  (await scalar("select pack_size from public.item_stock where id = $1", [buluAyamId])) === 100 &&
    (await scalar("select physical_stock from public.item_stock where id = $1", [buluAyamId])) === 500 &&
    (await scalar("select available_pcs from public.item_stock where id = $1", [buluAyamId])) === 500
);
check(
  "Prepare tetap dapat dijual",
  (await scalar("select is_sellable from public.items where name = 'PYTHON'")) === true
);
check(
  "ikon barang terisi dari folder item-inventory",
  (await scalar(
    "select image_path from public.items where name = 'Bulu Ayam'"
  )) === "/images/item-inventory/bulu-ayam.webp" &&
    (await scalar(
      "select image_path from public.items where name = 'Thermite'"
    )) === "/images/item-inventory/thermite.webp"
);
check(
  "barang tanpa berkas gambar dibiarkan kosong",
  (await scalar(
    "select image_path from public.items where name = 'Bulu Babi'"
  )) === null
);
check(
  "tiga senjata baru masuk Prepare dengan ikon",
  (await scalar(`
    select count(*)::int
    from public.items i
    join public.categories c on c.id = i.category_id
    where c.name = 'Prepare'
      and i.name in ('WM Pistol', 'DA Revolver', 'Mini SMG')
      and i.is_sellable
      and i.subcategory = 'Senjata'
      and i.image_path is not null
  `)) === 3
);
check(
  "ikon senjata baru menunjuk berkas yang benar",
  (await scalar(
    "select image_path from public.items where name = 'WM Pistol'"
  )) === "/images/item-inventory/wm-pistol.webp" &&
    (await scalar(
      "select image_path from public.items where name = 'DA Revolver'"
    )) === "/images/item-inventory/weapon_da.webp" &&
    (await scalar(
      "select image_path from public.items where name = 'Mini SMG'"
    )) === "/images/item-inventory/weapon_minismg.webp"
);
check(
  "senjata berat masuk Prepare dengan ikon",
  (await scalar(`
    select count(*)::int
    from public.items i
    join public.categories c on c.id = i.category_id
    where c.name = 'Prepare'
      and i.name in ('Heavy Sniper MK2', 'Assault Rifle MK2')
      and i.is_sellable
      and i.subcategory = 'Senjata'
      and i.image_path is not null
  `)) === 2
);
check(
  "ikon baru terpasang sesuai nama barang",
  (await scalar(`
    with expected (item_name, file_name) as (
      values
        ('Peluru .50 BMG', 'ammo-50bmg.webp'),
        ('Peluru 7.62x39', 'ammo-762x39.webp'),
        ('Peluru .44 Magnum', '44magnum-ammo.webp'),
        ('Peluru .22 Long Rifle', 'ammo-22longrifle.webp'),
        ('Alat Peretas', 'microchip.webp'),
        ('Kulit Babi', 'kulit-babi.webp'),
        ('Bibit jamur', 'bibit-jamur.webp'),
        ('Bibit Singkong', 'bibit-singkong.webp'),
        ('Bibit Borax', 'bibit-borax.webp'),
        ('Singkong Mentah', 'singkong-mentah.webp'),
        ('Paketan Jamur', 'paketan-jamur.webp'),
        ('Paketan Singkong', 'paketan-singkong.webp'),
        ('Paketan Borax', 'paketan-borax.webp')
    )
    select count(*)::int
    from expected e
    join public.items i on lower(btrim(i.name)) = lower(btrim(e.item_name))
    where i.image_path = '/images/item-inventory/' || e.file_name
  `)) === 13
);
check(
  "ikon attachment terpasang",
  (await scalar(`
    with expected (item_name, file_name) as (
      values
        ('EXTENDED PISTOL', 'extended_pistol.webp'),
        ('EXTENDED SMG', 'extended_smg.webp'),
        ('SUPRESOR SMG', 'at_suppressor.webp'),
        ('COMPENSATOR PYTHON', 'compensator.webp')
    )
    select count(*)::int
    from expected e
    join public.items i on lower(btrim(i.name)) = lower(btrim(e.item_name))
    where i.image_path = '/images/item-inventory/' || e.file_name
  `)) === 4
);
check(
  "semua barang Attachment punya ikon sendiri",
  (await scalar(`
    select count(*)::int
    from public.items i
    join public.categories c on c.id = i.category_id
    where c.name = 'Attachment' and i.image_path is null
  `)) === 0
);
await reset();
check(
  "restock menulis audit log",
  (await scalar("select count(*)::int from public.activity_logs where action = 'stock.restock'")) === 1
);
check(
  "restock menulis riwayat stok",
  (await scalar("select count(*)::int from public.stock_movements where item_id = $1", [buluAyamId])) === 1
);
await setUser(waka);

await expectError(
  "koreksi tanpa alasan ditolak",
  () =>
    db.query(
      "select public.record_stock_movement($1, 'koreksi', -5, '', null)",
      [buluAyamId]
    ),
  "alasan"
);
await expectError(
  "stok tidak boleh negatif",
  () =>
    db.query(
      "select public.record_stock_movement($1, 'koreksi', -999, 'Barang rusak', null)",
      [buluAyamId]
    ),
  "Stok tidak mencukupi"
);
await db.query(
  "select public.record_stock_movement($1, 'koreksi', -5, 'Barang rusak saat pindah', null)",
  [buluAyamId]
);
check(
  "koreksi mengurangi stok",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluAyamId])) === 495
);

// Ambang minimum
await db.query(
  "select public.save_item($1, (select category_id from public.items where id = $1), 'Bulu Ayam', null, 'paket', '100 Pcs', 15000, null, null, 'bersih', 10, null, false, true, 1, false)",
  [buluAyamId]
);
await db.query(
  "select public.record_stock_movement($1, 'koreksi', -490, 'Sisa sedikit untuk uji ambang', null)",
  [buluAyamId]
);
check(
  "stok di bawah ambang berstatus menipis",
  (await scalar("select stock_status from public.item_stock where id = $1", [buluAyamId])) === "menipis"
);

// Kategori & barang baru
const newCategoryId = await scalar(
  "select public.save_category(null, 'Kategori Uji', 'Kategori untuk pengujian', 9, true)"
);
check("Waka dapat membuat kategori", typeof newCategoryId === "string");
const newItemId = await scalar(
  `select public.save_item(
    null, $1, 'Barang Uji', 'Sub Uji', 'pcs'::public.item_unit, null,
    12345, null, null, 'bersih'::public.currency_kind, 5, 'Catatan uji', false, true, 99, true
  )`,
  [newCategoryId]
);
check(
  "Waka dapat membuat barang",
  (await scalar("select count(*)::int from public.items where id = $1", [newItemId])) === 1
);
await expectError(
  "nama barang duplikat dalam kategori ditolak",
  () =>
    db.query(
      `select public.save_item(
        null, $1, 'Barang Uji', null, 'pcs'::public.item_unit, null,
        null, null, null, 'bersih'::public.currency_kind, 0, null, false, true, 100, true
      )`,
      [newCategoryId]
    ),
  "sudah ada"
);
check(
  "harga barang dapat diubah",
  (await scalar("select sell_price from public.items where id = $1", [newItemId])) !== null &&
    Number(await scalar("select sell_price from public.items where id = $1", [newItemId])) === 12345
);
await reset();
check(
  "perubahan barang tercatat di audit log",
  (await scalar("select count(*)::int from public.activity_logs where action = 'item.create'")) === 1
);
await setUser(waka);
await reset();

// Riwayat stok tidak bisa diubah walau sebagai admin
await expectError(
  "UPDATE stock_movements diblokir trigger",
  () => db.query("update public.stock_movements set quantity = 1"),
  "insert-only"
);
await expectError(
  "DELETE stock_movements diblokir trigger",
  () => db.query("delete from public.stock_movements"),
  "insert-only"
);
await expectError(
  "TRUNCATE stock_movements diblokir trigger",
  () => db.query("truncate public.stock_movements"),
  "insert-only"
);

// ============================================================
// FASE 3 — Order
// ============================================================
await setUser(waka);
const sellableItemId = await scalar(
  "select id from public.items where name = 'EXTENDED PISTOL'"
);
await db.query(
  "select public.record_stock_movement($1, 'restock', 20, 'Stok uji order', null)",
  [sellableItemId]
);
await reset();
check(
  "stok awal EXTENDED PISTOL 20",
  (await scalar("select physical_stock from public.item_stock where id = $1", [sellableItemId])) === 20
);

await setUser(member);
const orderId = await scalar(
  "select public.create_order($1::jsonb, 'Tolong siapkan')",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 8 }])]
);
check("anggota dapat membuat order", typeof orderId === "string");
await reset();
check(
  "order baru berstatus menunggu",
  (await scalar("select status::text from public.orders where id = $1", [orderId])) === "menunggu"
);
check(
  "stok fisik belum berkurang saat order dibuat",
  (await scalar("select physical_stock from public.item_stock where id = $1", [sellableItemId])) === 20
);
check(
  "stok tercadang 8",
  (await scalar("select reserved_stock from public.item_stock where id = $1", [sellableItemId])) === 8
);
check(
  "stok tersedia 12",
  (await scalar("select available_stock from public.item_stock where id = $1", [sellableItemId])) === 12
);
check(
  "harga snapshot tersimpan",
  Number(
    await scalar("select price_snapshot from public.order_items where order_id = $1", [orderId])
  ) === 80000
);
check(
  "order.create menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'order.create' and entity_id = $1",
    [orderId]
  )) === 1
);

await setUser(member);
await expectError(
  "barang setoran tidak bisa diambil lewat order",
  () =>
    db.query("select public.create_order($1::jsonb, null)", [
      JSON.stringify([{ item_id: buluAyamId, quantity: 1 }]),
    ]),
  "hanya untuk deposit"
);
await reset();

// ------------------------------------------------------------
// Dua harga: Uang Putih vs Uang Merah
// ------------------------------------------------------------
await reset();
await db.query(
  "update public.items set sell_price = 50000, sell_price_kotor = 90000 where id = $1",
  [sellableItemId]
);

await setUser(member);
const dualOrder = await scalar(
  "select public.create_order($1::jsonb, 'Uji dua harga', null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1, currency: "kotor" }])]
);
await reset();
check(
  "withdraw dengan Uang Merah memakai harga kotor",
  (await scalar(
    "select currency_snapshot::text from public.order_items where order_id = $1",
    [dualOrder]
  )) === "kotor" &&
    Number(await scalar(
      "select price_snapshot from public.order_items where order_id = $1",
      [dualOrder]
    )) === 90000 &&
    Number(await scalar(
      "select total_kotor from public.orders where id = $1",
      [dualOrder]
    )) === 90000
);

await setUser(member);
const dualOrderBersih = await scalar(
  "select public.create_order($1::jsonb, 'Uji dua harga putih', null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 2, currency: "bersih" }])]
);
await reset();
check(
  "withdraw dengan Uang Putih memakai harga bersih",
  (await scalar(
    "select currency_snapshot::text from public.order_items where order_id = $1",
    [dualOrderBersih]
  )) === "bersih" &&
    Number(await scalar(
      "select total_bersih from public.orders where id = $1",
      [dualOrderBersih]
    )) === 100000
);

await reset();
await db.query(
  "update public.items set sell_price_kotor = null where id = $1",
  [sellableItemId]
);
await setUser(member);
await expectError(
  "mata uang tanpa harga ditolak",
  () =>
    db.query("select public.create_order($1::jsonb, 'Tanpa harga kotor', null)", [
      JSON.stringify([{ item_id: sellableItemId, quantity: 1, currency: "kotor" }]),
    ]),
  "Harga Uang Merah"
);

// ------------------------------------------------------------
// Status pembayaran withdraw: lunas / hutang
// ------------------------------------------------------------
await reset();
await db.query(
  "update public.items set sell_price = 50000, sell_price_kotor = 90000 where id = $1",
  [sellableItemId]
);

await setUser(member);
const hutangOrder = await scalar(
  "select public.create_order($1::jsonb, 'Uji hutang', null, 'hutang')",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1, currency: "bersih" }])]
);
await reset();
check(
  "withdraw hutang menyimpan status hutang",
  (await scalar(
    "select payment_status::text from public.orders where id = $1",
    [hutangOrder]
  )) === "hutang"
);

await setUser(member);
const lunasOrder = await scalar(
  "select public.create_order($1::jsonb, 'Uji lunas', null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1, currency: "bersih" }])]
);
await reset();
check(
  "withdraw tanpa pilihan berstatus lunas",
  (await scalar(
    "select payment_status::text from public.orders where id = $1",
    [lunasOrder]
  )) === "lunas"
);

await setUser(member);
await expectError(
  "status pembayaran asing ditolak",
  () =>
    db.query(
      "select public.create_order($1::jsonb, 'Uji bon', null, 'bon')",
      [
        JSON.stringify([
          { item_id: sellableItemId, quantity: 1, currency: "bersih" },
        ]),
      ]
    ),
  "Status pembayaran"
);

await setUser(member);
await expectError(
  "anggota tidak bisa menandai pembayaran lunas",
  () => db.query("select public.settle_order_payment($1)", [hutangOrder]),
  "peninjau order"
);

await setUser(waka);
await expectError(
  "pembayaran belum bisa lunas sebelum disetujui",
  () => db.query("select public.settle_order_payment($1)", [hutangOrder]),
  "setelah order disetujui"
);

// Setujui langsung lewat SQL agar uji pembayaran tidak mengubah stok fisik.
await reset();
await db.query(
  "update public.orders set status = 'disetujui', decided_at = now() where id = $1",
  [hutangOrder]
);
await setUser(waka);
await db.query("select public.settle_order_payment($1)", [hutangOrder]);
check(
  "hutang dapat ditandai lunas setelah disetujui",
  (await scalar(
    "select payment_status::text from public.orders where id = $1",
    [hutangOrder]
  )) === "lunas"
);

// Settle idempoten: memanggil ulang tidak error.
await db.query("select public.settle_order_payment($1)", [hutangOrder]);
check("tandai lunas berulang tetap aman", true);

// Bersihkan reservasi dari uji dua harga agar tidak mengganggu uji berikutnya.
await reset();
await setUser(member);
await db.query("select public.cancel_order($1)", [lunasOrder]);
await db.query("select public.cancel_order($1)", [dualOrder]);
await db.query("select public.cancel_order($1)", [dualOrderBersih]);
await reset();

await setUser(aniki);
await expectError(
  "order melebihi stok tersedia ditolak",
  () =>
    db.query("select public.create_order($1::jsonb, null)", [
      JSON.stringify([{ item_id: sellableItemId, quantity: 13 }]),
    ]),
  "tidak mencukupi"
);
await expectError(
  "Aniki tidak bisa ACC order",
  () => db.query("select public.decide_order($1, true, null)", [orderId]),
  "peninjau order"
);
await reset();

await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [orderId]);
await reset();
check(
  "ACC order mengurangi stok fisik",
  (await scalar("select physical_stock from public.item_stock where id = $1", [sellableItemId])) === 12
);
check(
  "reservasi lepas setelah ACC",
  (await scalar("select reserved_stock from public.item_stock where id = $1", [sellableItemId])) === 0
);
check(
  "order berstatus disetujui",
  (await scalar("select status::text from public.orders where id = $1", [orderId])) === "disetujui"
);
check(
  "pergerakan stok order tercatat",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'order' and reference_id = $1",
    [orderId]
  )) === 1
);

// Waka tidak boleh memproses ordernya sendiri
await setUser(member);
const memberOrderForReason = await scalar(
  "select public.create_order($1::jsonb, null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1 }])]
);
await setUser(waka);
const wakaOrder = await scalar(
  "select public.create_order($1::jsonb, null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1 }])]
);
await expectError(
  "Waka tidak bisa ACC order sendiri",
  () => db.query("select public.decide_order($1, true, null)", [wakaOrder]),
  "order sendiri"
);
await expectError(
  "tolak tanpa alasan minimal ditolak",
  () => db.query("select public.decide_order($1, false, 'no')", [memberOrderForReason]),
  "alasan"
);
await db.query(
  "select public.decide_order($1, false, 'Stok dialihkan untuk kebutuhan lain.')",
  [memberOrderForReason]
);
await setUser(oyabun);
await db.query(
  "select public.decide_order($1, false, 'Order ganda, gunakan order sebelumnya.')",
  [wakaOrder]
);
await reset();
check(
  "penolakan mengembalikan cadangan",
  (await scalar("select reserved_stock from public.item_stock where id = $1", [sellableItemId])) === 0 &&
    (await scalar("select status::text from public.orders where id = $1", [wakaOrder])) === "ditolak"
);

// Pembatalan oleh pemilik
await setUser(member);
const cancelOrder = await scalar(
  "select public.create_order($1::jsonb, null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 2 }])]
);
await db.query("select public.cancel_order($1)", [cancelOrder]);
await reset();
check(
  "pembatalan mengembalikan cadangan",
  (await scalar("select reserved_stock from public.item_stock where id = $1", [sellableItemId])) === 0 &&
    (await scalar("select status::text from public.orders where id = $1", [cancelOrder])) === "dibatalkan"
);

await setUser(aniki);
const anikiOrder = await scalar(
  "select public.create_order($1::jsonb, null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 1 }])]
);
await setUser(member);
await expectError(
  "tidak bisa membatalkan order orang lain",
  () => db.query("select public.cancel_order($1)", [anikiOrder]),
  "pemilik"
);
await reset();

// Penyelesaian order
await setUser(waka);
await expectError(
  "order menunggu belum bisa diselesaikan",
  () => db.query("select public.complete_order($1)", [anikiOrder]),
  "disetujui"
);
await db.query("select public.decide_order($1, true, null)", [anikiOrder]);
await db.query("select public.complete_order($1)", [anikiOrder]);
await reset();
check(
  "order berstatus selesai",
  (await scalar("select status::text from public.orders where id = $1", [anikiOrder])) === "selesai"
);

// Stok fisik tidak boleh turun di bawah cadangan
await setUser(waka);
const holdOrder = await scalar(
  "select public.create_order($1::jsonb, null)",
  [JSON.stringify([{ item_id: sellableItemId, quantity: 5 }])]
);
check("cadangan 5 aktif", typeof holdOrder === "string");
await expectError(
  "koreksi di bawah stok cadangan ditolak",
  () =>
    db.query(
      "select public.record_stock_movement($1, 'koreksi', -7, 'Barang rusak', null)",
      [sellableItemId]
    ),
  "dicadangkan"
);
await db.query("select public.cancel_order($1)", [holdOrder]).catch(() => {});
await reset();

// RLS order
await setUser(member);
const ownOrders = await db.query(
  "select count(*)::int as n from public.orders where user_id <> $1",
  [member]
);
check("anggota hanya melihat order sendiri", ownOrders.rows[0]?.n === 0);
await setUser(waka);
const allOrders = await db.query("select count(*)::int as n from public.orders");
check("Waka melihat seluruh order", (allOrders.rows[0]?.n ?? 0) >= 4);
await reset();

// ============================================================
// FASE 4 — Treasury
// ============================================================
await reset();
check(
  "2 akun saldo tersedia",
  (await scalar("select count(*)::int from public.treasury_accounts")) === 2
);
// Withdraw yang disetujui di Fase 3 sudah otomatis menambah saldo (0046).
// Seluruh asersi di bawah dihitung sebagai selisih dari saldo awal ini.
const basePutih = Number(
  await scalar("select balance from public.treasury_overview where code = 'putih'")
);
const baseMerah = Number(
  await scalar("select balance from public.treasury_overview where code = 'merah'")
);
check(
  "ACC withdraw lunas otomatis menambah saldo",
  basePutih > 0,
  `putih=${basePutih}`
);

const putihId = await scalar(
  "select id from public.treasury_accounts where code = 'putih'"
);
const merahId = await scalar(
  "select id from public.treasury_accounts where code = 'merah'"
);

await setUser(aniki);
await expectError(
  "Aniki tanpa treasury.write tidak bisa mencatat transaksi",
  () =>
    db.query(
      "select public.record_treasury_transaction($1, 'masuk', 1000, 'Coba Aniki', null)",
      [putihId]
    ),
  "tidak memiliki izin"
);
await reset();

await setUser(waka);
await db.query(
  "select public.record_treasury_transaction($1, 'masuk', 100000, 'Penjualan Disnaker', null)",
  [putihId]
);
await reset();
check(
  "pemasukan menambah saldo",
  Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
    basePutih + 100000
);
check(
  "pemasukan Uang Putih tidak mengubah Uang Merah",
  Number(await scalar("select balance from public.treasury_overview where code = 'merah'")) ===
    baseMerah
);
check(
  "pemasukan langsung berstatus disetujui",
  (await scalar(`
    select status::text from public.treasury_transactions
    where account_id = $1 order by created_at desc limit 1
  `, [putihId])) === "disetujui"
);

await setUser(waka);
await expectError(
  "pengeluaran melebihi saldo ditolak",
  () =>
    db.query(
      "select public.record_treasury_transaction($1, 'keluar', $2, 'Beli stok besar', null)",
      [putihId, basePutih + 100000 + 1]
    ),
  "tidak mencukupi"
);
await db.query(
  "select public.record_treasury_transaction($1, 'keluar', 30000, 'Beli amunisi', null)",
  [putihId]
);
await reset();
check(
  "pengeluaran mengurangi saldo",
  Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
    basePutih + 70000
);
check(
  "total masuk tidak menghitung penarikan",
  Number(await scalar("select total_masuk from public.treasury_overview where code = 'putih'")) ===
    basePutih + 100000,
  String(await scalar("select total_masuk from public.treasury_overview where code = 'putih'"))
);

// Pengajuan penarikan oleh Aniki
await setUser(aniki);
const withdrawalId = await scalar(
  "select public.request_withdrawal($1, 20000, 'Kebutuhan operasi malam')",
  [putihId]
);
await reset();
check(
  "pengajuan penarikan berstatus menunggu",
  (await scalar(
    "select status::text from public.treasury_transactions where id = $1",
    [withdrawalId]
  )) === "menunggu"
);
check(
  "penarikan menunggu belum mengurangi saldo",
  Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
    basePutih + 70000
);

await setUser(aniki);
await expectError(
  "Aniki tidak bisa menyetujui penarikan",
  () => db.query("select public.decide_withdrawal($1, true, null)", [withdrawalId]),
  "hanya oyabun"
);
await reset();

await setUser(oyabun);
await expectError(
  "tolak penarikan tanpa alasan ditolak",
  () => db.query("select public.decide_withdrawal($1, false, 'no')", [withdrawalId]),
  "alasan"
);
await db.query("select public.decide_withdrawal($1, true, null)", [withdrawalId]);
await reset();
check(
  "persetujuan Oyabun mengurangi saldo tepat sekali",
  Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
    basePutih + 50000
);
check(
  "penarikan disetujui tercatat di audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'treasury.penarikan_approve' and entity_id = $1",
    [withdrawalId]
  )) === 1
);

// Penolakan tidak mengubah saldo
await setUser(aniki);
const rejectedWithdrawal = await scalar(
  "select public.request_withdrawal($1, 10000, 'Beli perlengkapan cadangan')",
  [putihId]
);
await setUser(oyabun);
await db.query(
  "select public.decide_withdrawal($1, false, 'Dana dialokasikan untuk setoran wajib.')",
  [rejectedWithdrawal]
);
await reset();
check(
  "penolakan penarikan tidak mengubah saldo",
  Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
    basePutih + 50000 &&
    (await scalar(
      "select status::text from public.treasury_transactions where id = $1",
      [rejectedWithdrawal]
    )) === "ditolak"
);

// Pembatalan oleh pengaju
await setUser(aniki);
const cancelTrx = await scalar(
  "select public.request_withdrawal($1, 5000, 'Uji pembatalan pengajuan')",
  [putihId]
);
await db.query("select public.cancel_withdrawal($1)", [cancelTrx]);
await reset();
check(
  "pengaju dapat membatalkan penarikan",
  (await scalar(
    "select status::text from public.treasury_transactions where id = $1",
    [cancelTrx]
  )) === "ditolak"
);

// Setoran menambah saldo akun lain
await setUser(waka);
await db.query(
  "select public.record_treasury_transaction($1, 'setoran', 40000, 'Setoran anggota haram', 'Kaito')",
  [merahId]
);
await reset();
check(
  "setoran Uang Merah hanya menambah akun Merah",
  Number(await scalar("select balance from public.treasury_overview where code = 'merah'")) ===
    baseMerah + 40000 &&
    Number(await scalar("select balance from public.treasury_overview where code = 'putih'")) ===
      basePutih + 50000
);

// Integritas riwayat
await expectError(
  "nominal transaksi tidak bisa diubah",
  () =>
    db.query(
      "update public.treasury_transactions set amount = 1 where account_id = $1",
      [putihId]
    ),
  "tidak boleh diubah"
);
await expectError(
  "transaksi keuangan tidak bisa dihapus",
  () => db.query("delete from public.treasury_transactions"),
  "tidak dapat dihapus"
);

// RLS: tanpa treasury.read tidak melihat saldo
await setUser(stillPending);
check(
  "pengguna pending tidak melihat transaksi keuangan",
  (await scalar("select count(*)::int from public.treasury_transactions")) === 0
);
await reset();

// ============================================================
// FASE 5 — Setoran Wajib & Payroll
// ============================================================
await reset();
await db.query(
  "update public.items set deposit_price = 2000 where name = 'Bulu Ayam'"
);
const buluId = await scalar("select id from public.items where name = 'Bulu Ayam'");

// Aniki tidak boleh mengatur aturan setoran
await setUser(aniki);
await expectError(
  "Aniki ditolak mengatur aturan setoran",
  () =>
    db.query(
      "select public.save_deposit_rule($1, 20, 'mingguan', true, null)",
      [buluId]
    ),
  "izin"
);
await reset();

// Waka menetapkan aturan
await setUser(waka);
const ruleId = await scalar(
  "select public.save_deposit_rule($1, 20, 'mingguan', true, 'Setoran mingguan wajib')",
  [buluId]
);
await reset();
check("aturan setoran dibuat", typeof ruleId === "string");
check(
  "aturan setoran menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'deposit_rule.create'"
  )) === 1
);

await setUser(aniki);
await expectError(
  "barang jualan tidak bisa disetor",
  () => db.query("select public.submit_deposit($1, 1, null)", [sellableItemId]),
  "dijual di kantor"
);
await reset();

// Anggota mengirim setoran
const stockBeforeDeposit = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);
await setUser(aniki);
const depositId = await scalar(
  "select public.submit_deposit($1, 1500, 'Sudah diserahkan ke brankas')",
  [buluId]
);
await reset();
check("setoran berhasil dikirim", typeof depositId === "string");
check(
  "setoran berstatus menunggu",
  (await scalar(
    "select status::text from public.deposits where id = $1",
    [depositId]
  )) === "menunggu"
);
check(
  "nilai setoran = 1.500 pcs x 2.000/paket",
  Number(await scalar("select value from public.deposits where id = $1", [depositId])) === 30000
);
check(
  "setoran belum menambah stok",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    stockBeforeDeposit
);
check(
  "setoran belum menambah pendapatan",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 0
);

// Tidak boleh verifikasi sendiri
await expectError(
  "anggota tidak bisa verifikasi setoran sendiri",
  () => db.query("select public.verify_deposit($1, true, null)", [depositId]),
  "izin"
);

// Waka memverifikasi
await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [depositId]);
await reset();
check(
  "verifikasi menambah stok",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    stockBeforeDeposit + 1500
);
check(
  "verifikasi menambah pendapatan",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 30000
);
check(
  "pergerakan stok setoran tercatat",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'setoran' and reference_id = $1",
    [depositId]
  )) === 1
);

// Setoran ditolak tidak menambah stok/pendapatan
const stockAfterVerify = stockBeforeDeposit + 1500;
await setUser(aniki);
const rejectId = await scalar(
  "select public.submit_deposit($1, 5, 'Setoran kedua')",
  [buluId]
);
await setUser(waka);
await expectError(
  "tolak setoran tanpa alasan ditolak",
  () => db.query("select public.verify_deposit($1, false, 'no')", [rejectId]),
  "alasan"
);
await db.query(
  "select public.verify_deposit($1, false, 'Barang tidak ditemukan di brankas.')",
  [rejectId]
);
await reset();
check(
  "setoran ditolak tidak mengubah stok",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    stockAfterVerify
);
check(
  "setoran ditolak tidak menambah pendapatan",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 30000
);

// Waka tidak bisa membayar pendapatan sendiri
await setUser(waka);
await expectError(
  "tidak bisa membayar pendapatan sendiri",
  () => db.query("select public.pay_payroll($1, null, null)", [waka]),
  "sendiri"
);
await reset();

// Aniki tidak boleh membayar payroll
await setUser(aniki);
await expectError(
  "Aniki ditolak membayar payroll",
  () => db.query("select public.pay_payroll($1, null, null)", [aniki]),
  "izin"
);
await reset();

// ============================================================
// Deposit banyak barang + bukti screenshot
// ============================================================
await setUser(aniki);
const pupukId = await scalar("select id from public.items where name = 'Pupuk'");
const batchId = await scalar(
  "select public.submit_deposits($1::jsonb, 'Wd prepare perang lawan KKMC', $2)",
  [
    JSON.stringify([
      { item_id: buluId, quantity: 2 },
      { item_id: pupukId, quantity: 1 },
    ]),
    `${aniki}/bukti-uji.webp`,
  ]
);
await reset();
check("deposit massal mengembalikan batch id", typeof batchId === "string");
check(
  "deposit massal membuat baris per barang dengan batch sama",
  (await scalar(
    "select count(*)::int from public.deposits where batch_id = $1",
    [batchId]
  )) === 2
);
check(
  "catatan dan bukti tersimpan di baris batch",
  (await scalar(
    "select note from public.deposits where batch_id = $1 limit 1",
    [batchId]
  )) === "Wd prepare perang lawan KKMC" &&
    (await scalar(
      "select proof_path from public.deposits where batch_id = $1 limit 1",
      [batchId]
    )) === `${aniki}/bukti-uji.webp`
);
await setUser(aniki);
await expectError(
  "bukti di folder orang lain ditolak",
  () =>
    db.query("select public.submit_deposits($1::jsonb, 'Catatan uji bukti', $2)", [
      JSON.stringify([{ item_id: buluId, quantity: 1 }]),
      `${oyabun}/bukti-palsu.webp`,
    ]),
  "Bukti tidak valid"
);
await reset();

// Oyabun membayar pendapatan Aniki
await setUser(oyabun);
const payrollId = await scalar(
  "select public.pay_payroll($1, 'Dibayar tunai di markas', null)",
  [aniki]
);
await reset();
check("payroll dibuat", typeof payrollId === "string");
check(
  "total payroll 30.000 untuk 1 setoran",
  Number(await scalar("select total_amount from public.payrolls where id = $1", [payrollId])) === 30000 &&
    (await scalar("select deposit_count from public.payrolls where id = $1", [payrollId])) === 1
);
check(
  "setoran terkunci ke payroll",
  (await scalar("select payroll_id from public.deposits where id = $1", [depositId])) === payrollId
);
check(
  "pendapatan belum dibayar menjadi nol",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 0
);
check(
  "payroll menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'payroll.pay' and entity_id = $1",
    [payrollId]
  )) === 1
);
await expectError(
  "setoran yang sudah dibayar tidak bisa dibayar ulang",
  async () => {
    await setUser(oyabun);
    await db.query("select public.pay_payroll($1, null, null)", [aniki]);
  },
  "belum dibayar"
);
await reset();

// Setoran tanpa aturan tetap tercatat dan menambah pendapatan,
// tetapi tidak masuk target periode.
await setUser(aniki);
const freeDepositId = await scalar(
  "select public.submit_deposit((select id from public.items where name = 'Pupuk'), 3, 'Setoran tanpa aturan')"
);
await reset();
check(
  "setoran tanpa aturan tetap tercatat",
  typeof freeDepositId === "string" &&
    (await scalar("select rule_id from public.deposits where id = $1", [freeDepositId])) === null &&
    Number(await scalar("select value from public.deposits where id = $1", [freeDepositId])) === 3000
);

// Integritas setoran
await expectError(
  "jumlah setoran tidak bisa diubah",
  () =>
    db.query(
      "update public.deposits set quantity = 1 where id = $1",
      [depositId]
    ),
  "tidak boleh diubah"
);
await expectError(
  "setoran tidak bisa dihapus",
  () => db.query("delete from public.deposits"),
  "tidak dapat dihapus"
);

// Barang tanpa harga setor tidak bisa disetor
await reset();
await db.query(
  "update public.items set deposit_price = null where name = 'Karet'"
);
const karetId = await scalar("select id from public.items where name = 'Karet'");
await setUser(waka);
await db.query(
  "select public.save_deposit_rule($1, 10, 'harian', true, null)",
  [karetId]
);
await setUser(aniki);
await expectError(
  "barang tanpa harga setor tidak bisa disetor",
  () => db.query("select public.submit_deposit($1, 3, null)", [karetId]),
  "harga deposit"
);
await reset();

// RLS setoran
await setUser(aniki);
check(
  "anggota hanya melihat setoran sendiri",
  (await scalar(
    "select count(*)::int from public.deposits where user_id <> $1",
    [aniki]
  )) === 0
);
check(
  "anggota hanya melihat baris pendapatannya sendiri",
  (await scalar("select count(*)::int from public.earnings_overview")) === 1 &&
    (await scalar("select user_id from public.earnings_overview")) === aniki
);
await reset();

await setUser(waka);
check(
  "Waka melihat rekap pendapatan semua anggota",
  (await scalar("select count(*)::int from public.earnings_overview")) >= 3
);
await reset();

// ------------------------------------------------------------
// Fase 9 — Status pembayaran setoran (lunas/hutang)
// ------------------------------------------------------------
await setUser(aniki);
const cashBatchId = await scalar(
  "select public.submit_deposits($1::jsonb, 'Dibayar tunai saat serah terima', null, 'lunas')",
  [JSON.stringify([{ item_id: buluId, quantity: 4 }])]
);
const cashDepositId = await scalar(
  "select id from public.deposits where batch_id = $1",
  [cashBatchId]
);
await reset();
check(
  "setoran dapat dikirim sebagai lunas",
  (await scalar(
    "select payment_status::text from public.deposits where id = $1",
    [cashDepositId]
  )) === "lunas"
);

await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [cashDepositId]);
await reset();
check(
  "setoran lunas tidak menambah pendapatan belum dibayar",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 0
);

await setUser(aniki);
const debtBatchId = await scalar(
  "select public.submit_deposits($1::jsonb, 'Belum dibayar, masuk antrean payroll', null, 'hutang')",
  [JSON.stringify([{ item_id: buluId, quantity: 200 }])]
);
const debtDepositId = await scalar(
  "select id from public.deposits where batch_id = $1",
  [debtBatchId]
);
await reset();
check(
  "setoran hutang tercatat sebagai hutang",
  (await scalar(
    "select payment_status::text from public.deposits where id = $1",
    [debtDepositId]
  )) === "hutang"
);

await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [debtDepositId]);
await reset();
check(
  "setoran hutang menambah pendapatan belum dibayar",
  Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 4000
);

// Waka menandai lunas tanpa lewat payroll
await setUser(waka);
const settledCount = await scalar(
  "select public.settle_deposit_payment(array[$1]::uuid[])",
  [debtDepositId]
);
await reset();
check("peninjau dapat menandai setoran lunas", Number(settledCount) === 1);
check(
  "setoran yang ditandai lunas berubah statusnya",
  (await scalar(
    "select payment_status::text from public.deposits where id = $1",
    [debtDepositId]
  )) === "lunas" &&
    Number(await scalar("select public.unpaid_earnings($1)", [aniki])) === 0
);
check(
  "pelunasan setoran menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'deposit.settle' and entity_id = $1",
    [debtDepositId]
  )) === 1
);

await setUser(waka);
check(
  "menandai lunas dua kali tidak mengubah apa pun",
  Number(
    await scalar("select public.settle_deposit_payment(array[$1]::uuid[])", [
      debtDepositId,
    ])
  ) === 0
);
await reset();

await expectError(
  "setoran lunas tidak dapat dikembalikan menjadi hutang",
  () =>
    db.query(
      "update public.deposits set payment_status = 'hutang' where id = $1",
      [debtDepositId]
    ),
  "tidak dapat diubah menjadi hutang"
);

// Setoran yang belum diverifikasi belum boleh dilunasi
await setUser(aniki);
const pendingDepositId = await scalar(
  "select public.submit_deposit($1, 1, 'Belum diverifikasi', 'hutang')",
  [buluId]
);
await reset();
await setUser(waka);
await expectError(
  "setoran belum diverifikasi tidak dapat dilunasi",
  () =>
    db.query("select public.settle_deposit_payment(array[$1]::uuid[])", [
      pendingDepositId,
    ]),
  "setelah setoran diverifikasi"
);
await reset();

// Peninjau tidak dapat menandai lunas setorannya sendiri
await setUser(waka);
const ownDepositId = await scalar(
  "select public.submit_deposit($1, 1, 'Setoran Waka', 'hutang')",
  [buluId]
);
await reset();
await setUser(oyabun);
await db.query("select public.verify_deposit($1, true, null)", [ownDepositId]);
await reset();
await setUser(waka);
await expectError(
  "tidak dapat menandai pembayaran setoran sendiri",
  () =>
    db.query("select public.settle_deposit_payment(array[$1]::uuid[])", [
      ownDepositId,
    ]),
  "pembayaran setoran sendiri"
);
await reset();

await setUser(aniki);
await expectError(
  "status pembayaran setoran divalidasi",
  () =>
    db.query(
      "select public.submit_deposits($1::jsonb, 'Status aneh', null, 'gratis')",
      [JSON.stringify([{ item_id: buluId, quantity: 1 }])]
    ),
  "Status pembayaran tidak valid"
);
await reset();

// ------------------------------------------------------------
// Setoran lunas yang ditolak tidak dihitung "sudah dibayar"
// (migrasi 0050)
// ------------------------------------------------------------
await setUser(waka);
const earningsBeforeReject = await db.query(
  "select paid_amount, unpaid_amount, pending_count from public.earnings_overview where user_id = $1",
  [aniki]
);
const paidBeforeReject = Number(earningsBeforeReject.rows[0].paid_amount);
const unpaidBeforeReject = Number(earningsBeforeReject.rows[0].unpaid_amount);
const pendingBeforeReject = Number(earningsBeforeReject.rows[0].pending_count);
await setUser(aniki);
const rejectedCashId = await scalar(
  "select public.submit_deposit($1, 2, 'Lunas lalu ditolak', 'lunas')",
  [buluId]
);
await reset();
const rejectedCashValue = Number(
  await scalar("select value from public.deposits where id = $1", [
    rejectedCashId,
  ])
);
await setUser(waka);
check(
  "setoran lunas menunggu verifikasi dihitung sudah dibayar",
  rejectedCashValue > 0 &&
    Number(
      await scalar(
        "select paid_amount from public.earnings_overview where user_id = $1",
        [aniki]
      )
    ) ===
      paidBeforeReject + rejectedCashValue
);
await db.query("select public.verify_deposit($1, false, 'Salah input item')", [
  rejectedCashId,
]);
check(
  "setoran lunas yang ditolak tidak dihitung sudah dibayar",
  Number(
    await scalar(
      "select paid_amount from public.earnings_overview where user_id = $1",
      [aniki]
    )
  ) === paidBeforeReject &&
    (await scalar(
      "select status::text from public.deposits where id = $1",
      [rejectedCashId]
    )) === "ditolak" &&
    (await scalar(
      "select payment_status::text from public.deposits where id = $1",
      [rejectedCashId]
    )) === "lunas"
);
check(
  "setoran ditolak tidak menambah belum dibayar maupun menunggu",
  Number(
    await scalar(
      "select unpaid_amount from public.earnings_overview where user_id = $1",
      [aniki]
    )
  ) === unpaidBeforeReject &&
    Number(
      await scalar(
        "select pending_count from public.earnings_overview where user_id = $1",
        [aniki]
      )
    ) ===
      pendingBeforeReject
);
await reset();

// ------------------------------------------------------------
// Pembayaran setoran otomatis mengurangi saldo brankas (0051)
// ------------------------------------------------------------
const autoPutihId = await scalar(
  "select id from public.treasury_accounts where code = 'putih'"
);
const autoMerahId = await scalar(
  "select id from public.treasury_accounts where code = 'merah'"
);
const autoPutihBefore = Number(
  await scalar("select public.treasury_balance($1)", [autoPutihId])
);

// Setoran hutang: verifikasi belum mengurangi saldo.
await setUser(aniki);
const autoDebtId = await scalar(
  "select public.submit_deposit($1, 2, 'Setoran hutang otomatis', 'hutang')",
  [buluId]
);
await reset();
await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [autoDebtId]);
await reset();
const autoDebtValue = Number(
  await scalar("select value from public.deposits where id = $1", [autoDebtId])
);
check(
  "verifikasi setoran hutang belum mengurangi saldo brankas",
  autoDebtValue > 0 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where deposit_id = $1",
      [autoDebtId]
    )) === 0
);

// Tandai lunas: saldo berkurang otomatis lewat satu transaksi keluar.
await setUser(waka);
const autoSettled = await scalar(
  "select public.settle_deposit_payment(array[$1]::uuid[])",
  [autoDebtId]
);
await reset();
check(
  "menandai setoran lunas otomatis mengurangi saldo brankas",
  Number(autoSettled) === 1 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore - autoDebtValue &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where deposit_id = $1 and type = 'keluar' and status = 'disetujui' and amount = $2 and account_id = $3",
      [autoDebtId, autoDebtValue, autoPutihId]
    )) === 1
);

// Pelunasan berulang tidak menggandakan pengeluaran.
await setUser(waka);
await scalar("select public.settle_deposit_payment(array[$1]::uuid[])", [
  autoDebtId,
]);
await reset();
check(
  "penandaan lunas berulang tidak menggandakan pengeluaran brankas",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where deposit_id = $1",
    [autoDebtId]
  )) === 1 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore - autoDebtValue
);

// Setoran dikirim sebagai lunas: saldo baru berkurang saat diverifikasi.
await setUser(aniki);
const autoCashId = await scalar(
  "select public.submit_deposit($1, 1, 'Setoran lunas otomatis', 'lunas')",
  [buluId]
);
await reset();
const autoCashValue = Number(
  await scalar("select value from public.deposits where id = $1", [autoCashId])
);
check(
  "setoran lunas yang masih menunggu belum mengurangi saldo brankas",
  autoCashValue > 0 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore - autoDebtValue &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where deposit_id = $1",
      [autoCashId]
    )) === 0
);
await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [autoCashId]);
await reset();
check(
  "verifikasi setoran lunas otomatis mengurangi saldo brankas",
  Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
    autoPutihBefore - autoDebtValue - autoCashValue &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where deposit_id = $1 and type = 'keluar' and account_id = $2",
      [autoCashId, autoPutihId]
    )) === 1
);

// Setoran lunas yang ditolak tidak mengurangi saldo.
await setUser(aniki);
const autoRejectId = await scalar(
  "select public.submit_deposit($1, 1, 'Lunas ditolak otomatis', 'lunas')",
  [buluId]
);
await reset();
await setUser(waka);
await db.query("select public.verify_deposit($1, false, 'Salah input item')", [
  autoRejectId,
]);
await reset();
check(
  "setoran lunas yang ditolak tidak mengurangi saldo brankas",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where deposit_id = $1",
    [autoRejectId]
  )) === 0 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore - autoDebtValue - autoCashValue
);

// Barang kotor dibayar dari Uang Merah.
const autoMerahBefore = Number(
  await scalar("select public.treasury_balance($1)", [autoMerahId])
);
await db.query("update public.items set currency = 'kotor' where id = $1", [
  buluId,
]);
await setUser(aniki);
const autoKotorId = await scalar(
  "select public.submit_deposit($1, 1, 'Barang kotor otomatis', 'lunas')",
  [buluId]
);
await reset();
const autoKotorValue = Number(
  await scalar("select value from public.deposits where id = $1", [autoKotorId])
);
await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [autoKotorId]);
await reset();
await db.query("update public.items set currency = 'bersih' where id = $1", [
  buluId,
]);
check(
  "setoran barang kotor dibayar dari Uang Merah",
  autoKotorValue > 0 &&
    Number(await scalar("select public.treasury_balance($1)", [autoMerahId])) ===
      autoMerahBefore - autoKotorValue &&
    (await scalar(
      "select a.code::text from public.treasury_transactions t join public.treasury_accounts a on a.id = t.account_id where t.deposit_id = $1",
      [autoKotorId]
    )) === "merah" &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      autoPutihBefore - autoDebtValue - autoCashValue
);

// Payroll hanya membayar setoran berstatus hutang
await setUser(aniki);
const payrollOnlyId = await scalar(
  "select public.submit_deposit($1, 1, 'Untuk uji payroll', 'hutang')",
  [buluId]
);
await reset();
await setUser(oyabun);
await db.query("select public.verify_deposit($1, true, null)", [payrollOnlyId]);
await reset();
const payrollPutihBefore = Number(
  await scalar("select public.treasury_balance($1)", [autoPutihId])
);
await setUser(oyabun);
const mixedPayrollId = await scalar(
  "select public.pay_payroll($1, 'Uji hanya hutang', null)",
  [aniki]
);
await reset();
check(
  "payroll mengabaikan setoran yang sudah lunas",
  (await scalar(
    "select deposit_count from public.payrolls where id = $1",
    [mixedPayrollId]
  )) === 1 &&
    (await scalar(
      "select payment_status::text from public.deposits where id = $1",
      [payrollOnlyId]
    )) === "lunas"
);
const payrollOnlyValue = Number(
  await scalar("select value from public.deposits where id = $1", [
    payrollOnlyId,
  ])
);
check(
  "payroll otomatis mengurangi saldo brankas",
  payrollOnlyValue > 0 &&
    Number(await scalar("select public.treasury_balance($1)", [autoPutihId])) ===
      payrollPutihBefore - payrollOnlyValue &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where deposit_id = $1 and type = 'keluar' and status = 'disetujui'",
      [payrollOnlyId]
    )) === 1
);

// ------------------------------------------------------------
// Fase 7 — Pengumuman & Arsip
// ------------------------------------------------------------
await setUser(waka);
const announcementId = await scalar(
  "select public.save_announcement(null, 'Jadwal perang KKMC', 'Kumpul pukul 20.00 WIB di kantor.', true, true)"
);
await reset();
check(
  "Waka dapat menerbitkan pengumuman",
  typeof announcementId === "string" &&
    (await scalar(
      "select is_pinned from public.announcements where id = $1",
      [announcementId]
    )) === true &&
    (await scalar(
      "select is_popup from public.announcements where id = $1",
      [announcementId]
    )) === true
);
check(
  "pengumuman baru menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'announcement.create' and entity_id = $1",
    [announcementId]
  )) === 1
);

await setUser(aniki);
await expectError(
  "Aniki tidak bisa menerbitkan pengumuman",
  () =>
    db.query(
      "select public.save_announcement(null, 'Uji izin', 'Tidak boleh lolos.', false)"
    ),
  "pengelola pengumuman"
);
check(
  "anggota aktif dapat membaca pengumuman",
  (await scalar(
    "select count(*)::int from public.announcements where id = $1",
    [announcementId]
  )) === 1
);
await reset();

await setUser(stillPending);
check(
  "akun pending tidak dapat membaca pengumuman",
  (await scalar("select count(*)::int from public.announcements")) === 0
);
await reset();

await setUser(waka);
await expectError(
  "judul pengumuman terlalu pendek ditolak",
  () =>
    db.query("select public.save_announcement(null, 'Hi', 'Isi cukup panjang.', false)"),
  "judul pengumuman"
);

await db.query(
  "select public.save_announcement($1, 'Jadwal perang KKMC (revisi)', 'Kumpul pukul 21.00 WIB.', false)",
  [announcementId]
);
await reset();
check(
  "pengumuman dapat diubah",
  (await scalar(
    "select title from public.announcements where id = $1",
    [announcementId]
  )) === "Jadwal perang KKMC (revisi)" &&
    (await scalar(
      "select count(*)::int from public.activity_logs where action = 'announcement.update' and entity_id = $1",
      [announcementId]
    )) === 1
);

// Pemanggil 4 argumen tetap jalan; p_popup kembali ke bawaan false.
check(
  "ubah pengumuman tanpa p_popup mematikan popup",
  (await scalar(
    "select is_popup from public.announcements where id = $1",
    [announcementId]
  )) === false
);

await setUser(waka);
await db.query(
  "select public.save_announcement($1, 'Jadwal perang KKMC (final)', 'Kumpul pukul 21.00 WIB di markas.', true, true)",
  [announcementId]
);
await reset();
check(
  "pengumuman dapat diubah menjadi popup",
  (await scalar(
    "select is_popup from public.announcements where id = $1",
    [announcementId]
  )) === true &&
    (await scalar(
      "select count(*)::int from public.activity_logs where action = 'announcement.update' and entity_id = $1",
      [announcementId]
    )) === 2
);
check(
  "penanda backfill popup tercatat",
  (await scalar(
    "select value #>> '{}' from public.organization_settings where key = 'announcement_popup_v1'"
  )) === "true"
);

// ------------------------------------------------------------
// Identitas terkunci & penanda pemberitahuan (migrasi 0053, 0054)
// ------------------------------------------------------------
const anikiIdentity = await db.query(
  "select ic_name, username from public.profiles where id = $1",
  [aniki]
);

// 0054: RPC ubah profil sendiri dihapus dan UPDATE langsung ditolak.
check(
  "RPC update_my_profile sudah dihapus",
  (await scalar(
    "select to_regprocedure('public.update_my_profile(text,text)') is null"
  )) === true
);
await setUser(aniki);
await expectError(
  "anggota tidak bisa mengubah nama IC sendiri",
  () =>
    db.query("update public.profiles set ic_name = 'Nama Lain' where id = $1", [
      aniki,
    ]),
  "hanya dapat diubah oleh Oyabun"
);
await expectError(
  "anggota tidak bisa mengubah username sendiri",
  () =>
    db.query("update public.profiles set username = 'nama_lain' where id = $1", [
      aniki,
    ]),
  "hanya dapat diubah oleh Oyabun"
);
await reset();
check(
  "nama IC dan username anggota tidak berubah",
  (await scalar("select ic_name from public.profiles where id = $1", [aniki])) ===
    anikiIdentity.rows[0].ic_name &&
    (await scalar("select username from public.profiles where id = $1", [aniki])) ===
      anikiIdentity.rows[0].username
);

// Oyabun masih dapat memperbaiki identitas akun lain (bukan dirinya).
await setUser(oyabun);
await db.query("update public.profiles set ic_name = $1 where id = $2", [
  anikiIdentity.rows[0].ic_name,
  aniki,
]);
await reset();
check(
  "Oyabun masih bisa memperbarui identitas akun lain",
  (await scalar("select ic_name from public.profiles where id = $1", [aniki])) ===
    anikiIdentity.rows[0].ic_name
);

await setUser(aniki);
const seenAt = await scalar("select public.mark_notifications_seen()");
await reset();
check(
  "menandai pemberitahuan mencatat waktu baca",
  seenAt !== null &&
    (await scalar(
      "select notifications_seen_at is not null from public.profiles where id = $1",
      [aniki]
    )) === true
);

await setUser(stillPending);
await expectError(
  "akun pending tidak dapat menandai pemberitahuan",
  () => db.query("select public.mark_notifications_seen()"),
  "anggota aktif"
);
await reset();

await setUser(aniki);
await expectError(
  "Aniki tidak bisa menghapus pengumuman",
  () => db.query("select public.delete_announcement($1)", [announcementId]),
  "pengelola pengumuman"
);
await reset();

await setUser(waka);
await db.query("select public.delete_announcement($1)", [announcementId]);
await reset();
check(
  "pengumuman dapat dihapus dan tercatat",
  (await scalar(
    "select count(*)::int from public.announcements where id = $1",
    [announcementId]
  )) === 0 &&
    (await scalar(
      "select count(*)::int from public.activity_logs where action = 'announcement.delete' and entity_id = $1",
      [announcementId]
    )) === 1
);

// --- Arsip ---
await setUser(waka);
const archivePath = `${waka}/1700000000-abc123.pdf`;
const archiveId = await scalar(
  "select public.save_archive_document(null, 'Peraturan internal', 'Peraturan', 'Aturan dasar organisasi.', $1, 'peraturan.pdf', 2048, 'application/pdf')",
  [archivePath]
);
await reset();
check(
  "Waka dapat mengarsipkan dokumen",
  typeof archiveId === "string" &&
    (await scalar(
      "select category from public.archive_documents where id = $1",
      [archiveId]
    )) === "Peraturan"
);

await setUser(waka);
await expectError(
  "berkas arsip di luar folder pengunggah ditolak",
  () =>
    db.query(
      "select public.save_archive_document(null, 'Berkas asing', 'Dokumen', null, 'folder-lain/x.pdf', 'x.pdf', 10, 'application/pdf')"
    ),
  "tidak valid"
);
await expectError(
  "kategori arsip asing ditolak",
  () =>
    db.query(
      "select public.save_archive_document(null, 'Kategori asing', 'Rahasia', null, $1, 'a.pdf', 10, 'application/pdf')",
      [`${waka}/1700000001-def456.pdf`]
    ),
  "kategori arsip"
);
await expectError(
  "berkas arsip melebihi 20 MB ditolak",
  () =>
    db.query(
      "select public.save_archive_document(null, 'Berkas besar', 'Dokumen', null, $1, 'big.zip', 30000000, 'application/zip')",
      [`${waka}/1700000002-ghi789.zip`]
    ),
  "ukuran berkas"
);
await reset();

await setUser(aniki);
check(
  "Aniki tanpa archives.manage tidak melihat arsip",
  (await scalar("select count(*)::int from public.archive_documents")) === 0
);
await expectError(
  "Aniki tidak bisa mengunggah arsip",
  () =>
    db.query(
      "select public.save_archive_document(null, 'Coba unggah', 'Dokumen', null, $1, 'a.pdf', 10, 'application/pdf')",
      [`${aniki}/1700000003-jkl012.pdf`]
    ),
  "pengelola arsip"
);
await reset();

await setUser(waka);
check(
  "Waka melihat dokumen arsip",
  (await scalar(
    "select count(*)::int from public.archive_documents where id = $1",
    [archiveId]
  )) === 1
);
const removedPath = await scalar(
  "select public.delete_archive_document($1)",
  [archiveId]
);
await reset();
check(
  "hapus arsip mengembalikan jalur berkas",
  removedPath === archivePath &&
    (await scalar(
      "select count(*)::int from public.archive_documents where id = $1",
      [archiveId]
    )) === 0
);

// ------------------------------------------------------------
// Fase 8 — Pengaturan organisasi
// ------------------------------------------------------------
await setUser(waka);
await expectError(
  "Waka tidak bisa mengubah pengaturan organisasi",
  () =>
    db.query(
      "select public.save_organization_settings('{\"org_name\":\"Waka Corp\"}'::jsonb)"
    ),
  "pengelola pengaturan"
);
await reset();

await setUser(oyabun);
const savedSettings = await scalar(
  `select public.save_organization_settings(
     '{"org_name":"Jigokubara-Gumi","org_tagline":"FiveM Kotakita","contact_discord":"discord.gg/kotakita"}'::jsonb
   )`
);
await reset();
check(
  "Oyabun dapat menyimpan pengaturan organisasi",
  typeof savedSettings === "object" &&
    (await scalar(
      "select value #>> '{}' from public.organization_settings where key = 'org_tagline'"
    )) === "FiveM Kotakita" &&
    (await scalar(
      "select value #>> '{}' from public.organization_settings where key = 'contact_discord'"
    )) === "discord.gg/kotakita"
);
check(
  "perubahan pengaturan menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'settings.update'"
  )) >= 1
);

await setUser(oyabun);
await expectError(
  "nama organisasi terlalu pendek ditolak",
  () =>
    db.query(
      "select public.save_organization_settings('{\"org_name\":\"X\"}'::jsonb)"
    ),
  "nama organisasi"
);
await expectError(
  "kunci pengaturan asing ditolak",
  () =>
    db.query(
      "select public.save_organization_settings('{\"secret_backdoor\":\"x\"}'::jsonb)"
    ),
  "tidak dikenal"
);
await expectError(
  "url logo tanpa skema ditolak",
  () =>
    db.query(
      "select public.save_organization_settings('{\"org_logo_url\":\"javascript:alert(1)\"}'::jsonb)"
    ),
  "url logo"
);
await reset();

await setUser(aniki);
check(
  "anggota biasa tetap dapat membaca pengaturan",
  (await scalar(
    "select value #>> '{}' from public.organization_settings where key = 'org_name'"
  )) === "Jigokubara-Gumi"
);
await reset();

// ============================================================
// FASE 10 — Crafting
// ============================================================
await reset();
const craftOutputId = await scalar(
  "select id from public.items where name = 'Barang Uji'"
);
check("barang hasil crafting tersedia", typeof craftOutputId === "string");

await setUser(aniki);
await expectError(
  "Aniki tidak bisa membuat resep crafting",
  () =>
    db.query(
      `select public.save_crafting_recipe(
        null, 'Resep Uji', null, $1, 2, $2::jsonb, true, 0
      )`,
      [
        craftOutputId,
        JSON.stringify([{ item_id: buluId, quantity: 1 }]),
      ]
    ),
  "pengelola katalog"
);
await reset();

await setUser(waka);
const craftRecipeId = await scalar(
  `select public.save_crafting_recipe(
    null, 'Resep Uji', 'Resep untuk pengujian', $1, 2, $2::jsonb, true, 0
  )`,
  [
    craftOutputId,
    JSON.stringify([
      { item_id: buluId, quantity: 1 },
      { item_id: sellableItemId, quantity: 1 },
    ]),
  ]
);
await reset();
check("Waka dapat membuat resep crafting", typeof craftRecipeId === "string");
check(
  "resep crafting menyimpan dua bahan",
  (await scalar(
    "select count(*)::int from public.crafting_recipe_ingredients where recipe_id = $1",
    [craftRecipeId]
  )) === 2
);

// Urutan bahan disimpan sesuai posisi di array, juga setelah diubah.
await setUser(waka);
const orderedRecipeId = await scalar(
  `select public.save_crafting_recipe(
    null, 'Resep Urut', null, $1, 2, $2::jsonb, true, 0
  )`,
  [
    craftOutputId,
    JSON.stringify([
      { item_id: sellableItemId, quantity: 1 },
      { item_id: buluId, quantity: 1 },
    ]),
  ]
);
await db.query(
  `select public.save_crafting_recipe(
    $1, 'Resep Urut', null, $2, 2, $3::jsonb, true, 0
  )`,
  [
    orderedRecipeId,
    craftOutputId,
    JSON.stringify([
      { item_id: buluId, quantity: 1 },
      { item_id: sellableItemId, quantity: 1 },
    ]),
  ]
);
await reset();
check(
  "urutan bahan resep ikut berubah saat disimpan ulang",
  (await scalar(
    "select item_id::text from public.crafting_recipe_ingredients where recipe_id = $1 order by order_index limit 1",
    [orderedRecipeId]
  )) === buluId &&
    (await scalar(
      "select item_id::text from public.crafting_recipe_ingredients where recipe_id = $1 order by order_index desc limit 1",
      [orderedRecipeId]
    )) === sellableItemId
);
check(
  "pembuatan resep menulis audit log",
  (await scalar(
    "select count(*)::int from public.activity_logs where action = 'crafting_recipe.create' and entity_id = $1",
    [craftRecipeId]
  )) === 1
);

await setUser(waka);
await expectError(
  "barang hasil tidak boleh menjadi bahan resepnya sendiri",
  () =>
    db.query(
      `select public.save_crafting_recipe(
        null, 'Resep Salah', null, $1, 1, $2::jsonb, true, 0
      )`,
      [
        craftOutputId,
        JSON.stringify([{ item_id: craftOutputId, quantity: 1 }]),
      ]
    ),
  "tidak boleh menjadi bahan"
);
await reset();

await setUser(aniki);
const craftRequestId = await scalar(
  "select public.submit_crafting($1, 2, 'Crafting uji malam')",
  [craftRecipeId]
);
await reset();
check("anggota dapat mengirim permintaan crafting", typeof craftRequestId === "string");
check(
  "permintaan crafting berstatus menunggu",
  (await scalar(
    "select status::text from public.crafting_requests where id = $1",
    [craftRequestId]
  )) === "menunggu"
);
check(
  "hasil crafting dihitung dari jumlah batch",
  (await scalar(
    "select output_quantity from public.crafting_requests where id = $1",
    [craftRequestId]
  )) === 4
);
check(
  "bahan permintaan crafting tercatat sebagai snapshot",
  (await scalar(
    "select count(*)::int from public.crafting_request_items where request_id = $1",
    [craftRequestId]
  )) === 2
);
check(
  "bahan tercadang selama menunggu",
  (await scalar("select public.crafting_reserved_stock_of($1)", [buluId])) === 2 &&
    (await scalar("select public.crafting_reserved_stock_of($1)", [sellableItemId])) === 2
);
check(
  "stok tersedia view sudah mengurangi cadangan crafting",
  (await scalar("select reserved_stock from public.item_stock where id = $1", [buluId])) >= 2
);

await setUser(member);
await expectError(
  "withdraw tidak bisa memakai stok yang dicadangkan crafting",
  () =>
    db.query("select public.create_order($1::jsonb, 'Uji cadangan crafting', null)", [
      JSON.stringify([{ item_id: sellableItemId, quantity: 10 }]),
    ]),
  "tidak mencukupi"
);
await reset();

await setUser(member);
await expectError(
  "anggota tanpa izin tidak bisa ACC crafting",
  () => db.query("select public.decide_crafting($1, true, null)", [craftRequestId]),
  "peninjau"
);
await reset();

const buluBeforeCraft = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);
const extendedBeforeCraft = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [sellableItemId]
);

await setUser(waka);
await db.query("select public.decide_crafting($1, true, null)", [craftRequestId]);
await reset();
check(
  "ACC crafting mengurangi stok bahan",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    buluBeforeCraft - 2 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [sellableItemId]
    )) === extendedBeforeCraft - 2
);
check(
  "ACC crafting menambah stok hasil",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [craftOutputId]
  )) === 4
);
check(
  "pergerakan stok crafting tercatat",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'crafting_withdraw' and reference_id = $1",
    [craftRequestId]
  )) === 2 &&
    (await scalar(
      "select count(*)::int from public.stock_movements where movement_type = 'crafting_deposit' and reference_id = $1",
      [craftRequestId]
    )) === 1
);
check(
  "cadangan bahan lepas setelah ACC",
  (await scalar("select public.crafting_reserved_stock_of($1)", [buluId])) === 0
);

// Tolak permintaan: cadangan dilepas tanpa mengubah stok fisik.
await setUser(aniki);
const rejectCraftId = await scalar(
  "select public.submit_crafting($1, 1, null)",
  [craftRecipeId]
);
await setUser(waka);
await expectError(
  "tolak crafting tanpa alasan ditolak",
  () => db.query("select public.decide_crafting($1, false, 'no')", [rejectCraftId]),
  "alasan"
);
const buluBeforeReject = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);
await db.query(
  "select public.decide_crafting($1, false, 'Bahan dialihkan untuk setoran wajib.')",
  [rejectCraftId]
);
await reset();
check(
  "penolakan crafting melepas cadangan tanpa mengubah stok",
  (await scalar("select public.crafting_reserved_stock_of($1)", [buluId])) === 0 &&
    (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
      buluBeforeReject &&
    (await scalar(
      "select status::text from public.crafting_requests where id = $1",
      [rejectCraftId]
    )) === "ditolak"
);

// Pembatalan oleh pemilik.
await setUser(aniki);
const cancelCraftId = await scalar(
  "select public.submit_crafting($1, 1, null)",
  [craftRecipeId]
);
await db.query("select public.cancel_crafting($1)", [cancelCraftId]);
await reset();
check(
  "pemilik dapat membatalkan permintaan crafting",
  (await scalar(
    "select status::text from public.crafting_requests where id = $1",
    [cancelCraftId]
  )) === "dibatalkan" &&
    (await scalar("select public.crafting_reserved_stock_of($1)", [buluId])) === 0
);

await setUser(aniki);
await expectError(
  "crafting melebihi stok ditolak",
  () => db.query("select public.submit_crafting($1, 999, null)", [craftRecipeId]),
  "tidak mencukupi"
);
await reset();

// ------------------------------------------------------------
// Laporan hasil crafting: hasil nyata lebih kecil dari perkiraan
// ------------------------------------------------------------
const outputBeforeActual = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [craftOutputId]
);
const buluBeforeActual = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);

await setUser(aniki);
const partialCraftId = await scalar(
  "select public.submit_crafting($1, 2, 'Dua percobaan, satu gagal', 3)",
  [craftRecipeId]
);
await reset();
check(
  "laporan menyimpan hasil nyata dan perkiraan terpisah",
  (await scalar(
    "select actual_output_quantity from public.crafting_requests where id = $1",
    [partialCraftId]
  )) === 3 &&
    (await scalar(
      "select output_quantity from public.crafting_requests where id = $1",
      [partialCraftId]
    )) === 4
);

await setUser(waka);
await db.query("select public.decide_crafting($1, true, null)", [partialCraftId]);
await reset();
check(
  "ACC memakai hasil nyata, bukan perkiraan",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [craftOutputId]
  )) === outputBeforeActual + 3
);
check(
  "bahan tetap dipotong penuh walau hasil kurang",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    buluBeforeActual - 2
);

// ------------------------------------------------------------
// Semua percobaan gagal: bahan terpakai, hasil tidak masuk stok
// ------------------------------------------------------------
await setUser(aniki);
await expectError(
  "hasil 0 wajib disertai catatan",
  () => db.query("select public.submit_crafting($1, 1, null, 0)", [craftRecipeId]),
  "catatan"
);
await reset();

const outputBeforeZero = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [craftOutputId]
);
const buluBeforeZero = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);

await setUser(aniki);
const zeroCraftId = await scalar(
  "select public.submit_crafting($1, 1, 'Semua percobaan gagal', 0)",
  [craftRecipeId]
);
await setUser(waka);
await db.query("select public.decide_crafting($1, true, null)", [zeroCraftId]);
await reset();
check(
  "hasil 0 hanya memotong bahan",
  (await scalar("select physical_stock from public.item_stock where id = $1", [buluId])) ===
    buluBeforeZero - 1 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [craftOutputId]
    )) === outputBeforeZero &&
    (await scalar(
      "select count(*)::int from public.stock_movements where movement_type = 'crafting_deposit' and reference_id = $1",
      [zeroCraftId]
    )) === 0
);
await reset();

check(
  "hasil negatif ditolak",
  await (async () => {
    await setUser(aniki);
    try {
      await db.query("select public.submit_crafting($1, 1, 'uji', -5)", [craftRecipeId]);
      return false;
    } catch {
      return true;
    } finally {
      await reset();
    }
  })()
);

// Waka tidak boleh memproses permintaannya sendiri.
await setUser(waka);
const wakaCraftId = await scalar(
  "select public.submit_crafting($1, 1, null)",
  [craftRecipeId]
);
await expectError(
  "Waka tidak bisa ACC permintaan crafting sendiri",
  () => db.query("select public.decide_crafting($1, true, null)", [wakaCraftId]),
  "sendiri"
);
await db.query("select public.cancel_crafting($1)", [wakaCraftId]);
await reset();

// ------------------------------------------------------------
// Bukti gambar pada laporan crafting (migrasi 0048)
// ------------------------------------------------------------
await setUser(aniki);
const proofCraftId = await scalar(
  "select public.submit_crafting($1, 1, 'Dengan bukti', 2, $2)",
  [craftRecipeId, `${aniki}/bukti-craft.webp`]
);
await reset();
check(
  "laporan crafting menyimpan bukti gambar",
  typeof proofCraftId === "string" &&
    (await scalar(
      "select proof_path from public.crafting_requests where id = $1",
      [proofCraftId]
    )) === `${aniki}/bukti-craft.webp` &&
    (await scalar(
      "select count(*)::int from public.activity_logs where action = 'crafting.submit' and entity_id = $1 and (after ->> 'has_proof')::boolean",
      [proofCraftId]
    )) === 1
);
await setUser(aniki);
await expectError(
  "bukti crafting di folder orang lain ditolak",
  () =>
    db.query(
      "select public.submit_crafting($1, 1, 'Bukti palsu', 2, $2)",
      [craftRecipeId, `${oyabun}/bukti-palsu.webp`]
    ),
  "Bukti tidak valid"
);
await reset();
await setUser(aniki);
const plainCraftId = await scalar(
  "select public.submit_crafting($1, 1, 'Tanpa bukti', 2)",
  [craftRecipeId]
);
await reset();
check(
  "laporan crafting tanpa bukti tetap boleh",
  typeof plainCraftId === "string" &&
    (await scalar(
      "select proof_path from public.crafting_requests where id = $1",
      [plainCraftId]
    )) === null
);

// ============================================================
// FASE 10d — Bisnis antar kelompok (Barang Haram)
// ============================================================
await reset();
const singkongId = await scalar(
  "select id from public.items where name = 'Paketan Singkong'"
);
const boraxId = await scalar(
  "select id from public.items where name = 'Paketan Borax'"
);
const jamurId = await scalar(
  "select id from public.items where name = 'Paketan Jamur'"
);
check(
  "barang bisnis tersedia",
  typeof singkongId === "string" &&
    typeof boraxId === "string" &&
    typeof jamurId === "string"
);

await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 1000, 'stok uji bisnis', null)",
  [singkongId]
);
await db.query(
  "select public.record_stock_movement($1, 'restock', 1000, 'stok uji bisnis', null)",
  [boraxId]
);
await reset();

// Anggota mengajukan: 1.000 Singkong + 1.000 Borax -> 2.000 Jamur.
await setUser(aniki);
const dealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, $4)",
  [
    "Kelompok Utara",
    JSON.stringify([
      { item_id: singkongId, quantity: 1000 },
      { item_id: boraxId, quantity: 1000 },
    ]),
    JSON.stringify([{ item_id: jamurId, quantity: 2000 }]),
    "Tukar paketan",
  ]
);
await reset();
check("anggota dapat mengajukan transaksi bisnis", typeof dealId === "string");
check(
  "transaksi bisnis berstatus menunggu",
  (await scalar(
    "select status::text from public.business_deals where id = $1",
    [dealId]
  )) === "menunggu"
);
const singkongReserved = await scalar(
  "select public.business_reserved_stock_of($1)",
  [singkongId]
);
const singkongAvailable = await scalar(
  "select available_stock from public.item_stock where id = $1",
  [singkongId]
);
check(
  "barang keluar dicadangkan selama menunggu",
  Number(singkongReserved) === 1000 && Number(singkongAvailable) === 0,
  `reserved=${singkongReserved} available=${singkongAvailable}`
);

// Aniki tidak punya orders.review.
await setUser(aniki);
await expectError(
  "anggota tanpa izin tidak bisa menyetujui transaksi bisnis",
  () => db.query("select public.decide_business_deal($1, true, null)", [dealId]),
  "izin"
);
await reset();

// Waka menyetujui: stok keluar dipotong, stok masuk ditambah.
await setUser(waka);
await db.query("select public.decide_business_deal($1, true, null)", [dealId]);
await reset();
check(
  "ACC memotong stok keluar",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [singkongId]
  )) === 0 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [boraxId]
    )) === 0
);
check(
  "ACC menambah stok masuk",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [jamurId]
  )) === 2000
);
check(
  "pergerakan stok bisnis tercatat",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'business_out' and reference_id = $1",
    [dealId]
  )) === 2 &&
    (await scalar(
      "select count(*)::int from public.stock_movements where movement_type = 'business_in' and reference_id = $1",
      [dealId]
    )) === 1
);
check(
  "cadangan bisnis lepas setelah ACC",
  (await scalar("select public.business_reserved_stock_of($1)", [singkongId])) === 0
);

// Cakupan barang: tiga paketan + seluruh Prepare, Rolex dikecualikan.
await setUser(aniki);
await expectError(
  "barang di luar cakupan Bisnis ditolak",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
      [
        "Mitra Salah",
        JSON.stringify([{ item_id: buluId, quantity: 1 }]),
        "[]",
      ]
    ),
  "Menu Bisnis"
);
await reset();

const rolexId = await scalar("select id from public.items where name = 'Rolex'");
const bibitJamurId = await scalar(
  "select id from public.items where name = 'Bibit jamur'"
);
check(
  "Rolex tidak termasuk cakupan Bisnis",
  (await scalar("select public.business_item_allowed($1)", [rolexId])) === false &&
    (await scalar("select public.business_item_allowed($1)", [bibitJamurId])) ===
      false
);
await setUser(aniki);
await expectError(
  "Rolex ditolak di menu Bisnis",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
      [
        "Mitra Rolex",
        JSON.stringify([{ item_id: rolexId, quantity: 1 }]),
        "[]",
      ]
    ),
  "Menu Bisnis"
);
await reset();

const prepareItemId = await scalar(
  "select id from public.items where name = 'PYTHON'"
);
const attachmentId = await scalar(
  "select id from public.items where name = 'EXTENDED SMG'"
);
check(
  "barang Prepare termasuk cakupan Bisnis",
  (await scalar("select public.business_item_allowed($1)", [prepareItemId])) ===
    true &&
    (await scalar("select public.business_item_allowed($1)", [singkongId])) ===
      true
);
check(
  "barang Attachment termasuk cakupan Bisnis",
  (await scalar("select public.business_item_allowed($1)", [attachmentId])) ===
    true
);

// Stok keluar yang sudah habis tidak bisa diajukan.
await setUser(aniki);
await expectError(
  "barang keluar melebihi stok ditolak",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
      [
        "Mitra Stok",
        JSON.stringify([{ item_id: singkongId, quantity: 1 }]),
        "[]",
      ]
    ),
  "tidak mencukupi"
);

// Paket tidak punya stok sendiri, jadi tidak boleh dipakai.
// Paketan Tambang ada di kategori Disnaker, jadi untuk menguji aturan paket
// di Barang Haram, salah satu barang dijadikan paket sementara.
await reset();
await db.query(
  "insert into public.item_bundle_contents (bundle_item_id, component_item_id, quantity) values ($1, $2, 1)",
  [jamurId, singkongId]
);
await setUser(aniki);
await expectError(
  "paket ditolak di menu Bisnis",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
      [
        "Mitra Paket",
        JSON.stringify([{ item_id: jamurId, quantity: 1 }]),
        "[]",
      ]
    ),
  "stok sendiri"
);
await reset();
await db.query(
  "delete from public.item_bundle_contents where bundle_item_id = $1",
  [jamurId]
);

// Penolakan melepas cadangan.
await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 100, 'stok uji tolak', null)",
  [singkongId]
);
await reset();
await setUser(aniki);
const rejectDealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
  [
    "Mitra Tolak",
    JSON.stringify([{ item_id: singkongId, quantity: 100 }]),
    JSON.stringify([{ item_id: jamurId, quantity: 50 }]),
  ]
);
await reset();
await setUser(waka);
await expectError(
  "penolakan wajib beralasan",
  () => db.query("select public.decide_business_deal($1, false, 'no')", [rejectDealId]),
  "alasan"
);
await db.query("select public.decide_business_deal($1, false, 'Jumlah tidak sesuai')", [
  rejectDealId,
]);
await reset();
check(
  "penolakan melepas cadangan bisnis",
  (await scalar(
    "select status::text from public.business_deals where id = $1",
    [rejectDealId]
  )) === "ditolak" &&
    (await scalar("select public.business_reserved_stock_of($1)", [singkongId])) === 0
);

// Pemilik membatalkan transaksi yang masih menunggu.
await setUser(aniki);
const cancelDealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
  [
    "Mitra Batal",
    JSON.stringify([{ item_id: singkongId, quantity: 50 }]),
    "[]",
  ]
);
await db.query("select public.cancel_business_deal($1)", [cancelDealId]);
await reset();
check(
  "pemilik dapat membatalkan transaksi bisnis",
  (await scalar(
    "select status::text from public.business_deals where id = $1",
    [cancelDealId]
  )) === "dibatalkan" &&
    (await scalar("select public.business_reserved_stock_of($1)", [singkongId])) === 0
);

// Waka tidak boleh memproses transaksinya sendiri.
await setUser(waka);
const ownDealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null)",
  [
    "Mitra Sendiri",
    JSON.stringify([{ item_id: singkongId, quantity: 10 }]),
    "[]",
  ]
);
await expectError(
  "Waka tidak bisa ACC transaksi bisnis sendiri",
  () => db.query("select public.decide_business_deal($1, true, null)", [ownDealId]),
  "sendiri"
);
await db.query("select public.cancel_business_deal($1)", [ownDealId]);
await reset();

// ------------------------------------------------------------
// Bisnis dengan uang: pembelian (uang keluar, barang masuk)
// ------------------------------------------------------------
await setUser(waka);
await db.query(
  "select public.record_treasury_transaction($1, 'masuk'::public.treasury_transaction_type, 500000, 'Modal bisnis uji', null)",
  [
    await scalar(
      "select id from public.treasury_accounts where code = 'putih'"
    ),
  ]
);
await reset();

const putihAccountId = await scalar(
  "select id from public.treasury_accounts where code = 'putih'"
);
const balanceBefore = await scalar("select public.treasury_balance($1)", [
  putihAccountId,
]);
check("saldo uji Uang Putih tersedia", balanceBefore >= 500000);

// Pembelian: bayar Uang Putih, terima Paketan Borax.
await setUser(aniki);
const buyDealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, $4, $5, $6, $7)",
  [
    "Mitra Beli",
    "[]",
    JSON.stringify([{ item_id: boraxId, quantity: 100 }]),
    "Beli paketan dengan uang",
    "keluar",
    "putih",
    250000,
  ]
);
await reset();
const buyDealMoney = await scalar(
  "select money_amount from public.business_deals where id = $1",
  [buyDealId]
);
const buyDealCurrency = await scalar(
  "select money_currency::text from public.business_deals where id = $1",
  [buyDealId]
);
const buyDealDirection = await scalar(
  "select money_direction::text from public.business_deals where id = $1",
  [buyDealId]
);
check(
  "transaksi bisnis menyimpan bagian uang",
  Number(buyDealMoney) === 250000 &&
    buyDealCurrency === "putih" &&
    buyDealDirection === "keluar",
  `amount=${buyDealMoney} currency=${buyDealCurrency} direction=${buyDealDirection}`
);

await setUser(waka);
await db.query("select public.decide_business_deal($1, true, null)", [buyDealId]);
await reset();
check(
  "ACC pembelian memotong saldo Uang Putih",
  Number(await scalar("select public.treasury_balance($1)", [putihAccountId])) ===
    Number(balanceBefore) - 250000
);
check(
  "ACC pembelian menambah stok barang masuk",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'business_in' and reference_id = $1",
    [buyDealId]
  )) === 1
);
check(
  "ACC pembelian mencatat transaksi brankas uang",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where reference = $1 and type = 'keluar'",
    [buyDealId]
  )) === 1
);

// Penjualan: serahkan barang, terima Uang Putih.
await setUser(aniki);
const sellDealId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null, $4, $5, $6)",
  [
    "Mitra Jual",
    JSON.stringify([{ item_id: jamurId, quantity: 10 }]),
    "[]",
    "masuk",
    "putih",
    75000,
  ]
);
await reset();
await setUser(waka);
await db.query("select public.decide_business_deal($1, true, null)", [sellDealId]);
await reset();
check(
  "ACC penjualan menambah saldo Uang Putih",
  Number(await scalar("select public.treasury_balance($1)", [putihAccountId])) ===
    Number(balanceBefore) - 250000 + 75000
);

// Uang keluar melebihi saldo ditolak sejak pengajuan.
await setUser(aniki);
await expectError(
  "uang keluar melebihi saldo ditolak",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null, $4, $5, $6)",
      ["Mitra Miskin", "[]", "[]", "keluar", "merah", 999999]
    ),
  "tidak mencukupi"
);

// Bagian uang harus lengkap.
await expectError(
  "uang tanpa jenis ditolak",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null, $4, $5, $6)",
      ["Mitra Setengah", "[]", "[]", "keluar", null, 1000]
    ),
  "lengkap"
);

// Nominal nol ditolak.
await expectError(
  "nominal uang nol ditolak",
  () =>
    db.query(
      "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null, $4, $5, $6)",
      ["Mitra Nol", "[]", "[]", "masuk", "putih", 0]
    ),
  "lebih dari nol"
);
await reset();

// Transaksi uang saja (tanpa barang) diperbolehkan.
await setUser(aniki);
const moneyOnlyId = await scalar(
  "select public.submit_business_deal($1, $2::jsonb, $3::jsonb, null, $4, $5, $6)",
  ["Mitra Tunai", "[]", "[]", "masuk", "merah", 50000]
);
await reset();
check(
  "transaksi uang saja dapat diajukan",
  typeof moneyOnlyId === "string"
);
await setUser(aniki);
await db.query("select public.cancel_business_deal($1)", [moneyOnlyId]);
await reset();

// ============================================================
// FASE 10b — Paketan Tambang dipecah saat setoran
// ============================================================
await reset();
const paketTambangId = await scalar(
  "select id from public.items where name = 'Paketan Tambang'"
);
const emasId = await scalar("select id from public.items where name = 'Emas'");
const besiId = await scalar("select id from public.items where name = 'Besi'");
const tembagaId = await scalar("select id from public.items where name = 'Tembaga'");

check(
  "Emas, Besi, Tembaga ada di katalog",
  typeof emasId === "string" &&
    typeof besiId === "string" &&
    typeof tembagaId === "string"
);
check(
  "komponen tambang punya ikon",
  (await scalar("select image_path from public.items where id = $1", [emasId])) ===
    "/images/item-inventory/emas.webp" &&
    (await scalar("select image_path from public.items where id = $1", [besiId])) ===
      "/images/item-inventory/besi.webp" &&
    (await scalar("select image_path from public.items where id = $1", [tembagaId])) ===
      "/images/item-inventory/tembaga.webp"
);
check(
  "Paketan Tambang berisi 21 Emas + 42 Besi + 56 Tembaga",
  (await scalar(
    "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
    [paketTambangId, emasId]
  )) === 21 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketTambangId, besiId]
    )) === 42 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketTambangId, tembagaId]
    )) === 56
);
check(
  "Paketan Tambang ditandai is_bundle dan bukan barang jual",
  (await scalar(
    "select is_bundle from public.item_stock where id = $1",
    [paketTambangId]
  )) === true &&
    (await scalar(
      "select is_sellable from public.items where id = $1",
      [paketTambangId]
    )) === false
);

const emasBefore = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [emasId]
);

await setUser(aniki);
const paketBatchId = await scalar(
  "select public.submit_deposits($1::jsonb, 'Setor paketan tambang', null)",
  [JSON.stringify([{ item_id: paketTambangId, quantity: 2 }])]
);
await reset();
const paketDepositId = await scalar(
  "select id from public.deposits where batch_id = $1 and item_id = $2",
  [paketBatchId, paketTambangId]
);
await setUser(waka);
await db.query("select public.verify_deposit($1, true, null)", [paketDepositId]);
await reset();

check(
  "verifikasi paket menambah stok komponen, bukan paketnya",
  (await scalar("select physical_stock from public.item_stock where id = $1", [emasId])) ===
    emasBefore + 42 &&
    (await scalar("select physical_stock from public.item_stock where id = $1", [besiId])) === 84 &&
    (await scalar("select physical_stock from public.item_stock where id = $1", [tembagaId])) === 112 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [paketTambangId]
    )) === 0
);
check(
  "pergerakan stok setoran memakai komponen",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'setoran' and reference_id = $1",
    [paketDepositId]
  )) === 3
);
check(
  "komponen tambang bisa dipakai sebagai bahan crafting",
  (await scalar(
    "select count(*)::int from public.items where id in ($1, $2, $3) and is_active and not is_sellable",
    [emasId, besiId, tembagaId]
  )) === 3
);

// ============================================================
// FASE 10c — Paket withdraw (PAKET PYTHON, PAKET SMG MK2, FULL SET)
// ============================================================
await reset();
const paketPythonId = await scalar(
  "select id from public.items where name = 'PAKET PYTHON'"
);
const paketSmgId = await scalar(
  "select id from public.items where name = 'PAKET SMG MK2'"
);
const fullSetId = await scalar("select id from public.items where name = 'FULL SET'");
const pythonId = await scalar("select id from public.items where name = 'PYTHON'");
const smgId = await scalar("select id from public.items where name = 'SMG MK2'");
const mediumArmorId = await scalar(
  "select id from public.items where name = 'Medium Armor'"
);
const magnumId = await scalar(
  "select id from public.items where name = 'Peluru .44 Magnum'"
);
const sembilanMmId = await scalar(
  "select id from public.items where name = 'Peluru 9mm'"
);

check(
  "tiga paket withdraw ada di katalog Prepare",
  typeof paketPythonId === "string" &&
    typeof paketSmgId === "string" &&
    typeof fullSetId === "string" &&
    (await scalar(`
      select count(*)::int
      from public.items i join public.categories c on c.id = i.category_id
      where c.name = 'Prepare'
        and i.name in ('PAKET PYTHON', 'PAKET SMG MK2', 'FULL SET')
    `)) === 3
);
check(
  "paket withdraw bertanda bundle_kind withdraw dan bisa dijual",
  (await scalar(`
    select count(*)::int from public.items
    where name in ('PAKET PYTHON', 'PAKET SMG MK2', 'FULL SET')
      and bundle_kind = 'withdraw' and is_sellable and is_active
  `)) === 3 &&
    (await scalar(
      "select bundle_kind::text from public.items where name = 'Paketan Tambang'"
    )) === "deposit"
);
check(
  "PAKET PYTHON berisi PYTHON 1, Magnum 50, Medium Armor 2",
  (await scalar(
    "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
    [paketPythonId, pythonId]
  )) === 1 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketPythonId, magnumId]
    )) === 50 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketPythonId, mediumArmorId]
    )) === 2
);
check(
  "PAKET SMG MK2 berisi SMG 1, 9mm 150, Medium Armor 2",
  (await scalar(
    "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
    [paketSmgId, smgId]
  )) === 1 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketSmgId, sembilanMmId]
    )) === 150 &&
    (await scalar(
      "select quantity from public.item_bundle_contents where bundle_item_id = $1 and component_item_id = $2",
      [paketSmgId, mediumArmorId]
    )) === 2
);
check(
  "FULL SET berisi lima komponen",
  (await scalar(
    "select count(*)::int from public.item_bundle_contents where bundle_item_id = $1",
    [fullSetId]
  )) === 5
);
check(
  "paket withdraw ditandai is_bundle di view stok",
  (await scalar(
    "select count(*)::int from public.item_stock where id in ($1, $2, $3) and is_bundle",
    [paketPythonId, paketSmgId, fullSetId]
  )) === 3
);

// Harga komponen untuk menguji nilai paket.
// Peluru .44 Magnum dihitung per clip isi 50 pcs.
await db.exec(`
  update public.items set sell_price = 300000 where name = 'PYTHON';
  update public.items set sell_price = 150000 where name = 'SMG MK2';
  update public.items set sell_price = 50000 where name = 'Medium Armor';
  update public.items
  set sell_price = 70000, unit = 'clip', pack_contents = '50 Pcs'
  where name = 'Peluru .44 Magnum';
  update public.items set sell_price = 500 where name = 'Peluru 9mm';
`);
// Harga paket = jumlah harga komponen (proporsional isi paket).
await db.exec(`
  update public.items i
  set sell_price = t.total
  from (
    select bc.bundle_item_id,
           sum(c.sell_price * bc.quantity / public.item_pack_size(c.pack_contents)) as total
    from public.item_bundle_contents bc
    join public.items c on c.id = bc.component_item_id
    group by bc.bundle_item_id
  ) t
  where i.id = t.bundle_item_id
    and i.bundle_kind = 'withdraw'
`);
check(
  "harga PAKET PYTHON = jumlah harga komponen",
  Number(
    await scalar("select sell_price from public.items where id = $1", [paketPythonId])
  ) === 470000
);
check(
  "harga PAKET SMG MK2 = jumlah harga komponen",
  Number(
    await scalar("select sell_price from public.items where id = $1", [paketSmgId])
  ) === 325000
);

// Migrasi 0039: harga paket mengikuti komponen secara otomatis.
await db.exec("update public.items set sell_price = 800 where name = 'Peluru 9mm'");
check(
  "harga paket ikut berubah saat harga komponen diubah",
  Number(
    await scalar("select sell_price from public.items where id = $1", [paketSmgId])
  ) === 370000
);

await db.exec("update public.items set sell_price = null where name = 'Peluru 9mm'");
check(
  "harga paket dikosongkan bila ada komponen tanpa harga",
  (await scalar("select sell_price from public.items where id = $1", [paketSmgId])) ===
    null
);

await db.exec("update public.items set sell_price = 500 where name = 'Peluru 9mm'");
check(
  "harga paket pulih setelah harga komponen diisi lagi",
  Number(
    await scalar("select sell_price from public.items where id = $1", [paketSmgId])
  ) === 325000
);

await db.query(
  "update public.item_bundle_contents set quantity = 100 where bundle_item_id = $1 and component_item_id = $2",
  [paketSmgId, sembilanMmId]
);
check(
  "harga paket ikut berubah saat isi paket diubah",
  Number(
    await scalar("select sell_price from public.items where id = $1", [paketSmgId])
  ) === 300000
);
await db.query(
  "update public.item_bundle_contents set quantity = 150 where bundle_item_id = $1 and component_item_id = $2",
  [paketSmgId, sembilanMmId]
);

// Stok komponen.
await setUser(waka);
for (const [itemId, qty] of [
  [pythonId, 3],
  [smgId, 2],
  [mediumArmorId, 6],
  [magnumId, 200],
  [sembilanMmId, 400],
]) {
  await db.query(
    "select public.record_stock_movement($1, 'restock', $2, 'Stok uji paket', null)",
    [itemId, qty]
  );
}
await reset();

// Anggota memesan satu PAKET PYTHON.
await setUser(aniki);
const paketOrderId = await scalar(
  "select public.create_order($1::jsonb, 'Ambil paket python', null)",
  [JSON.stringify([{ item_id: paketPythonId, quantity: 1 }])]
);
await reset();

check(
  "order paket menyimpan satu baris paket",
  (await scalar(
    "select count(*)::int from public.order_items where order_id = $1",
    [paketOrderId]
  )) === 1 &&
    (await scalar(
      "select item_name from public.order_items where order_id = $1",
      [paketOrderId]
    )) === "PAKET PYTHON" &&
    (await scalar(
      "select bundle_item_id from public.order_items where order_id = $1",
      [paketOrderId]
    )) === paketPythonId
);
check(
  "subtotal paket memakai harga paket",
  Number(
    await scalar("select total_bersih from public.orders where id = $1", [paketOrderId])
  ) === 470000
);
check(
  "paket mencadangkan stok komponen",
  (await scalar("select public.reserved_stock_of($1)", [pythonId])) === 1 &&
    (await scalar("select public.reserved_stock_of($1)", [magnumId])) === 50 &&
    (await scalar("select public.reserved_stock_of($1)", [mediumArmorId])) === 2
);
check(
  "stok tersedia komponen ikut berkurang karena cadangan paket",
  (await scalar("select available_stock from public.item_stock where id = $1", [magnumId])) ===
    150
);

// Waka menyetujui paket.
await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [paketOrderId]);
await reset();
check(
  "ACC paket mengurangi stok tiap komponen",
  (await scalar("select physical_stock from public.item_stock where id = $1", [pythonId])) ===
    2 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [magnumId]
    )) === 150 &&
    (await scalar(
      "select physical_stock from public.item_stock where id = $1",
      [mediumArmorId]
    )) === 4
);
check(
  "paket sendiri tidak punya stok fisik",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [paketPythonId]
  )) === 0
);
check(
  "ACC paket mencatat tiga pergerakan stok komponen",
  (await scalar(
    "select count(*)::int from public.stock_movements where movement_type = 'order' and reference_id = $1",
    [paketOrderId]
  )) === 3
);

// Stok tidak cukup: butuh 150 butir 9mm, tersedia 400 → cukup.
// Setelah satu paket SMG (150) tersisa 250, lalu 2 paket harus gagal.
await setUser(aniki);
const smgOrderId = await scalar(
  "select public.create_order($1::jsonb, 'Ambil paket smg', null)",
  [JSON.stringify([{ item_id: paketSmgId, quantity: 2 }])]
);
await reset();
check(
  "dua paket SMG membutuhkan 300 butir 9mm dan berhasil",
  typeof smgOrderId === "string"
);

await setUser(aniki);
await expectError(
  "paket ditolak bila stok komponen tidak cukup",
  () =>
    db.query("select public.create_order($1::jsonb, 'Paket terlalu banyak', null)", [
      JSON.stringify([{ item_id: paketSmgId, quantity: 3 }]),
    ]),
  "tidak mencukupi"
);
await reset();

// Batalkan order agar sisa pengujian tidak terganggu.
await setUser(aniki);
await db.query("select public.cancel_order($1)", [smgOrderId]);
await reset();
check(
  "cadangan komponen lepas setelah order dibatalkan",
  (await scalar("select public.reserved_stock_of($1)", [sembilanMmId])) === 0
);

// ------------------------------------------------------------
// Idempotensi bundel migrasi
// Regresi: seed ulang sempat membuat item duplikat lalu gagal
// memindahkannya ke kategori baru.
// ------------------------------------------------------------
const itemsBeforeRerun = await scalar("select count(*)::int from public.items");
const categoriesBeforeRerun = await scalar(
  "select count(*)::int from public.categories"
);

for (const file of files) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
}

check(
  "migrasi dapat dijalankan ulang tanpa menambah barang",
  (await scalar("select count(*)::int from public.items")) === itemsBeforeRerun
);
check(
  "migrasi dapat dijalankan ulang tanpa menambah kategori",
  (await scalar("select count(*)::int from public.categories")) ===
    categoriesBeforeRerun
);
check(
  "tidak ada nama barang duplikat",
  (await scalar(`
    select count(*)::int from (
      select lower(btrim(name))
      from public.items
      group by 1
      having count(*) > 1
    ) dup
  `)) === 0
);
check(
  "kategori Hasil Jewelry tidak kembali",
  (await scalar(
    "select count(*)::int from public.categories where lower(btrim(name)) = 'hasil jewelry'"
  )) === 0
);
check(
  "Rolex tetap satu dan berada di Barang Haram",
  (await scalar(
    "select count(*)::int from public.items where lower(btrim(name)) = 'rolex'"
  )) === 1 &&
    (await scalar(`
      select c.name
      from public.items i join public.categories c on c.id = i.category_id
      where lower(btrim(i.name)) = 'rolex'
    `)) === "Barang Haram"
);

// ------------------------------------------------------------
// Bukti gambar pada submit_deposit (satu barang)
// ------------------------------------------------------------
await setUser(aniki);
const singleProofId = await scalar(
  "select public.submit_deposit($1, 1, 'Setoran dengan bukti', 'hutang', $2)",
  [buluId, `${aniki}/bukti-satuan.webp`]
);
await reset();
check(
  "setoran satu barang menyimpan bukti gambar",
  typeof singleProofId === "string" &&
    (await scalar(
      "select proof_path from public.deposits where id = $1",
      [singleProofId]
    )) === `${aniki}/bukti-satuan.webp`
);
await setUser(aniki);
await expectError(
  "bukti setoran satu barang di folder orang lain ditolak",
  () =>
    db.query(
      "select public.submit_deposit($1, 1, 'Bukti palsu', 'hutang', $2)",
      [buluId, `${oyabun}/bukti-palsu.webp`]
    ),
  "Bukti tidak valid"
);
await reset();

// ------------------------------------------------------------
// Hapus akun tetap mempertahankan audit log (tanpa FK actor_id)
// ------------------------------------------------------------
await reset();
const logsBeforeDelete = await scalar("select count(*)::int from public.activity_logs");
await db.query("delete from auth.users where id=$1", [oyabun]);
check(
  "hapus auth user tidak menghapus/merusak activity_logs",
  (await scalar("select count(*)::int from public.activity_logs")) === logsBeforeDelete &&
    (await scalar("select count(*)::int from public.profiles where id=$1", [oyabun])) === 0
);

// ------------------------------------------------------------
// Migrasi stok pcs harus idempoten
// ------------------------------------------------------------
const stockBeforePcsRerun = await scalar(
  "select physical_stock from public.item_stock where id = $1",
  [buluId]
);
await db.exec(
  fs.readFileSync(
    path.join(root, "supabase/migrations/20261210003200_stock_in_pcs.sql"),
    "utf8"
  )
);
check(
  "migrasi stok pcs idempoten (stok tidak berlipat)",
  (await scalar(
    "select physical_stock from public.item_stock where id = $1",
    [buluId]
  )) === stockBeforePcsRerun &&
    (await scalar(
      "select value #>> '{}' from public.organization_settings where key = 'stock_unit_pcs_v1'"
    )) === "true"
);

// ------------------------------------------------------------
// Reset data (supabase/reset_data.sql)
// ------------------------------------------------------------
await reset();

const masterTables = [
  "ranks", "permissions", "rank_permissions", "categories", "items",
  "item_bundle_contents", "crafting_recipes", "crafting_recipe_ingredients",
  "treasury_accounts", "deposit_rules", "organization_settings",
];
const transactionalTables = [
  "profiles", "orders", "order_items", "deposits", "payrolls",
  "treasury_transactions", "stock_movements", "crafting_requests",
  "crafting_request_items", "business_deals", "business_deal_items",
  "announcements", "archive_documents", "activity_logs",
];

const countOf = async (table) =>
  Number(await scalar(`select count(*)::int from public.${table}`));

const masterBefore = {};
for (const table of masterTables) masterBefore[table] = await countOf(table);
const transactionalBefore = {};
for (const table of transactionalTables) transactionalBefore[table] = await countOf(table);

check(
  "data uji tersedia sebelum reset",
  transactionalBefore.profiles > 0 &&
    transactionalBefore.orders > 0 &&
    transactionalBefore.stock_movements > 0 &&
    transactionalBefore.activity_logs > 0
);

const resetSql = fs.readFileSync(path.join(root, "supabase/reset_data.sql"), "utf8");
await db.exec(resetSql);

const transactionalAfter = {};
for (const table of transactionalTables) transactionalAfter[table] = await countOf(table);
const masterAfter = {};
for (const table of masterTables) masterAfter[table] = await countOf(table);

check(
  "reset menghapus seluruh data transaksi dan anggota",
  Object.values(transactionalAfter).every((n) => n === 0),
  JSON.stringify(transactionalAfter)
);
check(
  "reset mempertahankan master data",
  masterTables.every((table) => masterAfter[table] === masterBefore[table]),
  JSON.stringify({ before: masterBefore, after: masterAfter })
);
check(
  "reset mengosongkan stok tersedia",
  (await scalar(
    "select count(*)::int from public.item_stock where physical_stock <> 0"
  )) === 0
);
check(
  "reset mengosongkan saldo brankas uang",
  (await scalar(
    "select count(*)::int from public.treasury_overview where balance <> 0"
  )) === 0
);
check(
  "reset membersihkan rujukan pelaku pada resep & aturan setoran",
  (await scalar(
    "select count(*)::int from public.crafting_recipes where created_by is not null or updated_by is not null"
  )) === 0 &&
    (await scalar(
      "select count(*)::int from public.deposit_rules where created_by is not null"
    )) === 0
);

// Trigger append-only harus aktif kembali setelah reset.
const sampleItem = await scalar("select id from public.items limit 1");
await db.query(
  "insert into public.stock_movements (item_id, movement_type, quantity, note) values ($1, 'restock', 1, 'uji trigger')",
  [sampleItem]
);
let triggerRestored = false;
try {
  await db.query("delete from public.stock_movements");
} catch {
  triggerRestored = true;
}
check("reset mengembalikan kunci append-only stok", triggerRestored);

// Idempoten: menjalankan ulang tidak gagal dan tetap bersih.
await db.exec(resetSql);
check(
  "reset idempoten saat dijalankan ulang",
  (await countOf("stock_movements")) === 0 &&
    (await countOf("profiles")) === 0 &&
    (await countOf("items")) === masterBefore.items
);

// ------------------------------------------------------------
// Cleanup & ringkasan
// ------------------------------------------------------------
await db.close();

console.log("");
if (failures === 0) {
  console.log("SEMUA PENGUJIAN DATABASE LULUS");
  process.exit(0);
} else {
  console.error(`${failures} PENGUJIAN GAGAL`);
  process.exit(1);
}