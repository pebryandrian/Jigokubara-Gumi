// Uji preorder senjata: pesan walau stok kosong, tanpa mencadangkan stok.
// Dijalankan di PGlite dengan seluruh migrasi.
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const db = new PGlite();

let failures = 0;
function check(name, condition, extra = "") {
  if (condition) console.log(`PASS  ${name}`);
  else {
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
      !includes || String(error.message).toLowerCase().includes(includes.toLowerCase());
    if (ok) console.log(`PASS  ${name}`);
    else {
      failures += 1;
      console.error(`FAIL  ${name} (message: ${error.message})`);
    }
  }
}

async function setUser(id, role = "authenticated") {
  const claims = id ? JSON.stringify({ sub: id, role }) : JSON.stringify({ role });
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

await db.exec(`
  create schema if not exists auth;
  create table auth.users (
    id uuid primary key,
    email text unique,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub','')::uuid;
  $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  end $$;
  grant usage on schema public to anon, authenticated;
`);

const migrationDir = path.join(root, "supabase/migrations");
for (const file of fs.readdirSync(migrationDir).sort()) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
}

const oyabun = "11111111-1111-4111-8111-111111111111";
const aniki = "22222222-2222-4222-8222-222222222222";
const waka = "66666666-6666-4666-8666-666666666666";

await db.query(
  `insert into auth.users (id, email, raw_user_meta_data) values
   ($1,'oyabun@test.local','{"ic_name":"Renji Oyabun","username":"renji"}'),
   ($2,'aniki@test.local','{"ic_name":"Kaito Aniki","username":"kaito"}'),
   ($3,'waka@test.local','{"ic_name":"Sora Waka","username":"sora"}')`,
  [oyabun, aniki, waka]
);
await db.query(
  `update public.profiles set status='active', rank_id=(select id from public.ranks where name='Oyabun'), approved_at=now() where id=$1`,
  [oyabun]
);
await db.query(
  `update public.profiles set status='active', rank_id=(select id from public.ranks where name='Aniki'), approved_at=now() where id=$1`,
  [aniki]
);
await db.query(
  `update public.profiles set status='active', rank_id=(select id from public.ranks where name='Waka'), approved_at=now() where id=$1`,
  [waka]
);

// SMG MK2 adalah senjata tanpa stok awal.
const smgId = await scalar("select id from public.items where name = 'SMG MK2'");
const pythonId = await scalar("select id from public.items where name = 'PYTHON'");

// Harga jual disiapkan agar pengujian tidak bergantung pada isi seed.
await db.query(
  "update public.items set sell_price = 370000 where id = $1",
  [smgId]
);
await db.query(
  "update public.items set sell_price = 250000 where id = $1",
  [pythonId]
);

check(
  "SMG MK2 punya harga jual",
  Number(await scalar("select sell_price from public.items where id=$1", [smgId])) > 0
);
check(
  "SMG MK2 stok awal kosong",
  (await scalar("select coalesce(sum(quantity),0)::int from public.stock_movements where item_id=$1", [smgId])) === 0
);

// ------------------------------------------------------------
// 1. Withdraw biasa menolak stok kosong
// ------------------------------------------------------------
await setUser(aniki);
await expectError(
  "withdraw biasa ditolak saat stok kosong",
  () =>
    db.query(
      "select public.create_order($1::jsonb, 'Coba ambil tanpa stok', null)",
      [JSON.stringify([{ item_id: smgId, quantity: 2 }])]
    ),
  "tidak mencukupi"
);

// ------------------------------------------------------------
// 2. Preorder diterima walau stok kosong
// ------------------------------------------------------------
const preorderId = await scalar(
  "select public.create_order($1::jsonb, 'PO senjata buat perang', null)",
  [JSON.stringify([{ item_id: smgId, quantity: 2, preorder: true }])]
);
await reset();

check("preorder tersimpan", typeof preorderId === "string");
check(
  "order ditandai preorder",
  (await scalar("select is_preorder from public.orders where id=$1", [preorderId])) === true
);
check(
  "baris order ditandai preorder",
  (await scalar("select is_preorder from public.order_items where order_id=$1", [preorderId])) === true
);
check(
  "preorder tidak mencadangkan stok",
  (await scalar("select public.reserved_stock_of($1)", [smgId])) === 0
);
check(
  "stok tersedia tetap nol, bukan negatif",
  (await scalar("select available_stock from public.item_stock where id=$1", [smgId])) === 0
);
check(
  "harga preorder memakai harga jual",
  Number(await scalar("select total_bersih from public.orders where id=$1", [preorderId])) > 0
);

// ------------------------------------------------------------
// 3. ACC ditolak bila stok belum cukup
// ------------------------------------------------------------
await setUser(waka);
await expectError(
  "ACC preorder ditolak saat stok belum cukup",
  () => db.query("select public.decide_order($1, true, null)", [preorderId]),
  "belum cukup"
);
await reset();
check(
  "order tetap menunggu setelah ACC gagal",
  (await scalar("select status from public.orders where id=$1", [preorderId])) === "menunggu"
);

// ------------------------------------------------------------
// 4. Setelah stok ditambah, ACC berhasil
// ------------------------------------------------------------
await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 5, 'Stok preorder', null)",
  [smgId]
);
await db.query("select public.decide_order($1, true, null)", [preorderId]);
await reset();

check(
  "ACC preorder berhasil setelah stok ada",
  (await scalar("select status from public.orders where id=$1", [preorderId])) === "disetujui"
);
check(
  "stok terpotong saat ACC",
  (await scalar("select physical_stock from public.item_stock where id=$1", [smgId])) === 3
);

// ------------------------------------------------------------
// 5. Withdraw biasa tetap mencadangkan stok
// ------------------------------------------------------------
await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 5, 'Stok uji python', null)",
  [pythonId]
);
await reset();

await setUser(aniki);
const normalId = await scalar(
  "select public.create_order($1::jsonb, 'Ambil python biasa', null)",
  [JSON.stringify([{ item_id: pythonId, quantity: 1 }])]
);
await reset();
check(
  "withdraw biasa mencadangkan stok",
  (await scalar("select public.reserved_stock_of($1)", [pythonId])) === 1
);
check(
  "order biasa tidak ditandai preorder",
  (await scalar("select is_preorder from public.orders where id=$1", [normalId])) === false
);

// ------------------------------------------------------------
// 6. Daftar PO bisa dibaca anggota lain
// ------------------------------------------------------------
await setUser(oyabun);
const rows = await db.query(
  "select order_id, ic_name, items, total_quantity from public.preorder_overview"
);
await reset();
check("preorder_overview memuat PO", rows.rows.length === 1, `rows=${rows.rows.length}`);
check(
  "preorder_overview menyebut pemesan",
  rows.rows[0]?.ic_name === "Kaito Aniki",
  String(rows.rows[0]?.ic_name)
);
check(
  "preorder_overview memuat isi pesanan",
  JSON.stringify(rows.rows[0]?.items ?? []).includes("SMG MK2")
);
check(
  "order biasa tidak masuk daftar PO",
  rows.rows.every((row) => row.order_id !== normalId)
);

await db.close();
console.log(
  failures === 0
    ? "\nPREORDER LULUS — semua pemeriksaan"
    : `\n${failures} GAGAL`
);
process.exit(failures === 0 ? 0 : 1);
