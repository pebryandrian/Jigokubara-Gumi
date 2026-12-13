// Uji pemasukan withdraw otomatis ke brankas (migrasi 0046).
//
// Aturan yang diuji:
//   * ACC order lunas  → saldo bertambah saat itu.
//   * ACC order hutang → saldo belum bertambah.
//   * Tandai lunas     → saldo bertambah, tepat sekali.
//   * Order ditolak    → saldo tidak berubah.
//   * Satu order putih + merah menghasilkan dua baris, satu per akun.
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
      !includes ||
      String(error.message).toLowerCase().includes(includes.toLowerCase());
    if (ok) console.log(`PASS  ${name}`);
    else {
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
async function balance(code) {
  return Number(
    await scalar(
      "select balance from public.treasury_overview where code = $1",
      [code]
    )
  );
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
for (const [id, rank] of [
  [oyabun, "Oyabun"],
  [aniki, "Aniki"],
  [waka, "Waka"],
]) {
  await db.query(
    `update public.profiles
     set status = 'active',
         rank_id = (select id from public.ranks where name = $2),
         approved_at = now()
     where id = $1`,
    [id, rank]
  );
}

const smgId = await scalar("select id from public.items where name = 'SMG MK2'");
await db.query(
  "update public.items set sell_price = 200000, sell_price_kotor = 250000 where id = $1",
  [smgId]
);

// Stok awal supaya withdraw biasa bisa disetujui.
await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 50, 'Stok uji pemasukan', null)",
  [smgId]
);
await reset();

check("saldo putih awal nol", (await balance("putih")) === 0);
check("saldo merah awal nol", (await balance("merah")) === 0);

// ------------------------------------------------------------
// 1. ACC order lunas langsung menambah saldo
// ------------------------------------------------------------
await setUser(aniki);
const lunasId = await scalar(
  "select public.create_order($1::jsonb, 'Withdraw lunas uji', null)",
  [JSON.stringify([{ item_id: smgId, quantity: 2, currency: "bersih" }])]
);
await reset();

check("ACC belum dijalankan, saldo belum bertambah", (await balance("putih")) === 0);

await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [lunasId]);
await reset();

check(
  "ACC order lunas menambah Uang Putih sebesar total",
  (await balance("putih")) === 400000,
  String(await balance("putih"))
);
check("ACC order lunas tidak menyentuh Uang Merah", (await balance("merah")) === 0);

const incomeRow = await db.query(
  "select order_id, type::text, status::text, amount, description, reference from public.treasury_transactions where order_id = $1",
  [lunasId]
);
check("pemasukan tertaut ke order", incomeRow.rows.length === 1);
check(
  "pemasukan berjenis masuk dan langsung disetujui",
  incomeRow.rows[0]?.type === "masuk" && incomeRow.rows[0]?.status === "disetujui"
);
check(
  "keterangan memuat nomor withdraw dan pemesan",
  String(incomeRow.rows[0]?.description ?? "").includes("Withdraw #") &&
    String(incomeRow.rows[0]?.description ?? "").includes("Kaito Aniki")
);

// ACC berulang / perubahan status lanjutan tidak menggandakan saldo.
await db.query("update public.orders set status = 'selesai' where id = $1", [
  lunasId,
]);
check(
  "perubahan status lanjutan tidak menggandakan pemasukan",
  (await balance("putih")) === 400000 &&
    (await scalar(
      "select count(*)::int from public.treasury_transactions where order_id = $1",
      [lunasId]
    )) === 1
);

// ------------------------------------------------------------
// 2. Order hutang: belum menambah saldo sampai ditandai lunas
// ------------------------------------------------------------
await setUser(aniki);
const hutangId = await scalar(
  "select public.create_order($1::jsonb, 'Withdraw hutang uji', null, 'hutang')",
  [JSON.stringify([{ item_id: smgId, quantity: 3, currency: "kotor" }])]
);
await reset();

await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [hutangId]);
await reset();

check(
  "ACC order hutang belum menambah Uang Merah",
  (await balance("merah")) === 0,
  String(await balance("merah"))
);
check(
  "order hutang tidak punya baris pemasukan",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where order_id = $1",
    [hutangId]
  )) === 0
);

await setUser(waka);
await db.query("select public.settle_order_payment($1)", [hutangId]);
await reset();

check(
  "Tandai lunas menambah Uang Merah sebesar total",
  (await balance("merah")) === 750000,
  String(await balance("merah"))
);
check(
  "Tandai lunas mencatat pemasukan Uang Merah",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where order_id = $1",
    [hutangId]
  )) === 1
);

await setUser(waka);
await db.query("select public.settle_order_payment($1)", [hutangId]);
await reset();

check(
  "Tandai lunas berulang tidak menggandakan saldo",
  (await balance("merah")) === 750000,
  String(await balance("merah"))
);

// ------------------------------------------------------------
// 3. Order ditolak tidak menambah saldo
// ------------------------------------------------------------
await setUser(aniki);
const rejectId = await scalar(
  "select public.create_order($1::jsonb, 'Withdraw ditolak uji', null)",
  [JSON.stringify([{ item_id: smgId, quantity: 1, currency: "bersih" }])]
);
await reset();

await setUser(waka);
await db.query("select public.decide_order($1, false, 'Stok dialihkan untuk kebutuhan lain.')", [
  rejectId,
]);
await reset();

check(
  "order ditolak tidak menambah saldo",
  (await balance("putih")) === 400000,
  String(await balance("putih"))
);
check(
  "order ditolak tidak punya baris pemasukan",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where order_id = $1",
    [rejectId]
  )) === 0
);

// ------------------------------------------------------------
// 4. Satu order putih + merah → dua baris, satu per akun
// ------------------------------------------------------------
await setUser(aniki);
const mixedId = await scalar(
  "select public.create_order($1::jsonb, 'Withdraw campuran uji', null)",
  [
    JSON.stringify([
      { item_id: smgId, quantity: 1, currency: "bersih" },
      { item_id: smgId, quantity: 1, currency: "kotor" },
    ]),
  ]
);
await reset();

await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [mixedId]);
await reset();

check(
  "order campuran menambah kedua akun",
  (await balance("putih")) === 600000 && (await balance("merah")) === 1000000,
  `putih=${await balance("putih")} merah=${await balance("merah")}`
);
check(
  "order campuran punya satu baris per akun",
  (await scalar(
    "select count(*)::int from public.treasury_transactions where order_id = $1",
    [mixedId]
  )) === 2
);

// ------------------------------------------------------------
// 5. Preorder yang disetujui juga mencatat pemasukan
// ------------------------------------------------------------
await setUser(aniki);
const preorderId = await scalar(
  "select public.create_order($1::jsonb, 'PO uji pemasukan', null)",
  [JSON.stringify([{ item_id: smgId, quantity: 1, currency: "bersih", preorder: true }])]
);
await reset();

await setUser(waka);
await db.query("select public.decide_order($1, true, null)", [preorderId]);
await reset();

check(
  "ACC preorder mencatat pemasukan",
  (await balance("putih")) === 800000,
  String(await balance("putih"))
);

// ------------------------------------------------------------
// 6. Transaksi otomatis tetap tidak bisa diubah atau dihapus
// ------------------------------------------------------------
await expectError(
  "pemasukan otomatis tidak bisa diubah nominalnya",
  () =>
    db.query(
      "update public.treasury_transactions set amount = 1 where order_id = $1",
      [lunasId]
    ),
  "tidak boleh diubah"
);

await db.close();
console.log(
  failures === 0
    ? "\nPEMASUKAN WITHDRAW LULUS — semua pemeriksaan"
    : `\n${failures} GAGAL`
);
process.exit(failures === 0 ? 0 : 1);
