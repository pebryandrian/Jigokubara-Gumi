// Uji potong hutang otomatis di Payroll (migrasi 0055).
//
// Aturan yang diuji:
//   * Hutang putih hanya dipotong dari pendapatan putih; merah dari merah.
//   * Order terlama dilunasi lebih dulu.
//   * Potongan bisa sebagian; sisa hutang tetap ada.
//   * Order menjadi lunas saat sisa putih dan merah nol.
//   * Brankas mencatat pengeluaran bruto dan pemasukan pelunasan,
//     sehingga saldo bersih turun sebesar uang tunai yang dibayarkan.
//   * Opsi p_offset_debt = false melewati potongan.
//   * Tandai lunas manual melunasi sisa dan mencatat pemasukan sisanya.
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
async function payrollRow(id) {
  const result = await db.query(
    `select total_amount, debt_offset_putih, debt_offset_kotor, debt_orders,
            deposit_count
     from public.payrolls where id = $1`,
    [id]
  );
  return result.rows[0];
}
async function orderRow(id) {
  const result = await db.query(
    `select payment_status::text, paid_bersih, paid_kotor,
            total_bersih, total_kotor
     from public.orders where id = $1`,
    [id]
  );
  return result.rows[0];
}
async function orderIncomeSum(orderId, code) {
  return Number(
    await scalar(
      `select coalesce(sum(tt.amount), 0)
       from public.treasury_transactions tt
       join public.treasury_accounts a on a.id = tt.account_id
       where tt.order_id = $1 and a.code = $2 and tt.type = 'masuk'`,
      [orderId, code]
    )
  );
}
async function orderIncomeCount(orderId) {
  return Number(
    await scalar(
      "select count(*)::int from public.treasury_transactions where order_id = $1",
      [orderId]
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
const member1 = "21111111-1111-4111-8111-111111111111";
const member2 = "22222222-2222-4222-8222-222222222222";
const member3 = "23333333-3333-4333-8333-333333333333";
const member4 = "24444444-4444-4444-8444-444444444444";
const waka = "66666666-6666-4666-8666-666666666666";

await db.query(
  `insert into auth.users (id, email, raw_user_meta_data) values
   ($1,'oyabun@test.local','{"ic_name":"Renji Oyabun","username":"renji"}'),
   ($2,'m1@test.local','{"ic_name":"Anggota Satu","username":"anggota1"}'),
   ($3,'m2@test.local','{"ic_name":"Anggota Dua","username":"anggota2"}'),
   ($4,'m3@test.local','{"ic_name":"Anggota Tiga","username":"anggota3"}'),
   ($5,'m4@test.local','{"ic_name":"Anggota Empat","username":"anggota4"}'),
   ($6,'waka@test.local','{"ic_name":"Sora Waka","username":"sora"}')`,
  [oyabun, member1, member2, member3, member4, waka]
);
for (const [id, rank] of [
  [oyabun, "Oyabun"],
  [member1, "Aniki"],
  [member2, "Aniki"],
  [member3, "Aniki"],
  [member4, "Aniki"],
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

// Barang setoran: Pupuk (putih) dan EXTENDED PISTOL (merah), keduanya pcs.
const whiteItem = await scalar("select id from public.items where name = 'Pupuk'");
const redItem = await scalar(
  "select id from public.items where name = 'EXTENDED PISTOL'"
);
const smgId = await scalar("select id from public.items where name = 'SMG MK2'");

await db.query(
  `update public.items
   set deposit_price = 1000,
       is_sellable = false,
       currency = 'bersih',
       pack_contents = null
   where id = $1`,
  [whiteItem]
);
await db.query(
  `update public.items
   set deposit_price = 1000,
       is_sellable = false,
       currency = 'kotor',
       pack_contents = null
   where id = $1`,
  [redItem]
);
await db.query(
  `update public.items
   set sell_price = 100000,
       sell_price_kotor = 50000,
       is_sellable = true
   where id = $1`,
  [smgId]
);

await setUser(waka);
await db.query(
  "select public.record_stock_movement($1, 'restock', 500, 'Stok uji offset', null)",
  [smgId]
);
await reset();

async function createDeposit(memberId, itemId, quantity, note) {
  await setUser(memberId);
  const batchId = await scalar(
    "select public.submit_deposits($1::jsonb, $2, null, 'hutang')",
    [JSON.stringify([{ item_id: itemId, quantity }]), note]
  );
  await reset();
  const depositId = await scalar(
    "select id from public.deposits where batch_id = $1 limit 1",
    [batchId]
  );
  await setUser(waka);
  await db.query("select public.verify_deposit($1, true, null)", [depositId]);
  await reset();
  return depositId;
}

async function createDebtOrder(memberId, entries, note, createdAt) {
  await setUser(memberId);
  const orderId = await scalar(
    "select public.create_order($1::jsonb, $2, null, 'hutang')",
    [JSON.stringify(entries), note]
  );
  await reset();
  await setUser(waka);
  await db.query("select public.decide_order($1, true, null)", [orderId]);
  await reset();
  if (createdAt) {
    await db.query("update public.orders set created_at = $2 where id = $1", [
      orderId,
      createdAt,
    ]);
  }
  return orderId;
}

async function payPayroll(memberId, note, offsetDebt) {
  await setUser(waka);
  let payrollId;
  if (offsetDebt === undefined) {
    payrollId = await scalar(
      "select public.pay_payroll($1, $2, null)",
      [memberId, note]
    );
  } else {
    payrollId = await scalar(
      "select public.pay_payroll($1, $2, null, $3)",
      [memberId, note, offsetDebt]
    );
  }
  await reset();
  return payrollId;
}

// ------------------------------------------------------------
// 1. Potong sebagian, urut order terlama, mata uang dipisah
// ------------------------------------------------------------
await createDeposit(member1, whiteItem, 300, "Putih 300rb");
await createDeposit(member1, redItem, 100, "Merah 100rb");

const order1 = await createDebtOrder(
  member1,
  [{ item_id: smgId, quantity: 4, currency: "bersih" }],
  "Hutang putih 400rb (tertua)",
  "2026-01-01T00:00:00Z"
);
const order2 = await createDebtOrder(
  member1,
  [{ item_id: smgId, quantity: 2, currency: "bersih" }],
  "Hutang putih 200rb",
  "2026-01-02T00:00:00Z"
);

await setUser(waka);
const view1 = await db.query(
  `select unpaid_amount, unpaid_putih, unpaid_kotor, debt_putih, debt_kotor,
          debt_count
   from public.earnings_overview where user_id = $1`,
  [member1]
);
await reset();
check(
  "earnings_overview memisah pendapatan putih dan merah",
  Number(view1.rows[0]?.unpaid_amount) === 400000 &&
    Number(view1.rows[0]?.unpaid_putih) === 300000 &&
    Number(view1.rows[0]?.unpaid_kotor) === 100000,
  JSON.stringify(view1.rows[0])
);
check(
  "earnings_overview menghitung sisa hutang per mata uang",
  Number(view1.rows[0]?.debt_putih) === 600000 &&
    Number(view1.rows[0]?.debt_kotor) === 0 &&
    Number(view1.rows[0]?.debt_count) === 2,
  JSON.stringify(view1.rows[0])
);
check("saldo awal putih nol", (await balance("putih")) === 0);
check("saldo awal merah nol", (await balance("merah")) === 0);

const payroll1 = await payPayroll(member1, "Potong sebagian", true);
const p1 = await payrollRow(payroll1);
const o1After1 = await orderRow(order1);
const o2After1 = await orderRow(order2);

check(
  "payroll mencatat pendapatan bruto 400rb",
  Number(p1?.total_amount) === 400000 && Number(p1?.deposit_count) === 2,
  JSON.stringify(p1)
);
check(
  "potongan putih 300rb, merah tidak dipotong",
  Number(p1?.debt_offset_putih) === 300000 &&
    Number(p1?.debt_offset_kotor) === 0,
  JSON.stringify(p1)
);
check(
  "rincian debt_orders mencatat order tertua",
  Array.isArray(p1?.debt_orders) &&
    p1.debt_orders.length === 1 &&
    p1.debt_orders[0].order_id === order1 &&
    Number(p1.debt_orders[0].putih) === 300000,
  JSON.stringify(p1?.debt_orders)
);
check(
  "order tertua terpotong sebagian dan tetap hutang",
  Number(o1After1?.paid_bersih) === 300000 &&
    o1After1?.payment_status === "hutang",
  JSON.stringify(o1After1)
);
check(
  "order kedua belum tersentuh",
  Number(o2After1?.paid_bersih) === 0 &&
    o2After1?.payment_status === "hutang",
  JSON.stringify(o2After1)
);
check(
  "brankas putih tetap 0 karena potongan bukan uang tunai",
  (await balance("putih")) === 0,
  String(await balance("putih"))
);
check(
  "brankas merah turun 100rb (pendapatan merah dibayar tunai)",
  (await balance("merah")) === -100000,
  String(await balance("merah"))
);
check(
  "pemasukan order tertua bertahap 300rb",
  (await orderIncomeSum(order1, "putih")) === 300000 &&
    (await orderIncomeCount(order1)) === 1
);
check(
  "setoran payroll terkunci dan lunas",
  Number(
    await scalar(
      `select count(*)::int from public.deposits
       where user_id = $1 and payroll_id is not null and payment_status = 'lunas'`,
      [member1]
    )
  ) === 2
);
check(
  "audit log payroll mencatat potongan dan net amount",
  Number(
    await scalar(
      `select (after ->> 'debt_offset_putih')::numeric
       from public.activity_logs
       where action = 'payroll.pay' and entity_id = $1`,
      [payroll1]
    )
  ) === 300000 &&
    Number(
      await scalar(
        `select (after ->> 'net_amount')::numeric
         from public.activity_logs
         where action = 'payroll.pay' and entity_id = $1`,
        [payroll1]
      )
    ) === 100000
);

await setUser(waka);
const view1b = await db.query(
  "select debt_putih, debt_kotor, debt_count from public.earnings_overview where user_id = $1",
  [member1]
);
await reset();
check(
  "sisa hutang di view menjadi 300rb putih",
  Number(view1b.rows[0]?.debt_putih) === 300000 &&
    Number(view1b.rows[0]?.debt_kotor) === 0 &&
    Number(view1b.rows[0]?.debt_count) === 2,
  JSON.stringify(view1b.rows[0])
);

// Pendapatan putih berikutnya 200rb: lunasi order1 (sisa 100rb),
// lalu potong order2 100rb.
await createDeposit(member1, whiteItem, 200, "Putih 200rb");
const payroll2 = await payPayroll(member1, "Potong lanjutan", true);
const p2 = await payrollRow(payroll2);
const o1After2 = await orderRow(order1);
const o2After2 = await orderRow(order2);

check(
  "payroll kedua potong 200rb putih",
  Number(p2?.total_amount) === 200000 &&
    Number(p2?.debt_offset_putih) === 200000 &&
    Number(p2?.debt_offset_kotor) === 0 &&
    Number(p2?.total_amount) - Number(p2?.debt_offset_putih) === 0,
  JSON.stringify(p2)
);
check(
  "order tertua menjadi lunas setelah sisa 100rb dipotong",
  o1After2?.payment_status === "lunas" &&
    Number(o1After2?.paid_bersih) === 400000,
  JSON.stringify(o1After2)
);
check(
  "order kedua terpotong sebagian 100rb dari 200rb",
  o2After2?.payment_status === "hutang" &&
    Number(o2After2?.paid_bersih) === 100000,
  JSON.stringify(o2After2)
);
check(
  "brankas putih tetap 0 (potongan 200rb = pengeluaran 200rb)",
  (await balance("putih")) === 0,
  String(await balance("putih"))
);
check(
  "order tertua punya dua baris pemasukan total 400rb",
  (await orderIncomeCount(order1)) === 2 &&
    (await orderIncomeSum(order1, "putih")) === 400000
);
check(
  "order kedua punya satu baris pemasukan 100rb",
  (await orderIncomeCount(order2)) === 1 &&
    (await orderIncomeSum(order2, "putih")) === 100000
);

// Tandai lunas manual melunasi sisa order2 100rb.
await setUser(waka);
await db.query("select public.settle_order_payment($1)", [order2]);
await reset();
const o2Settled = await orderRow(order2);
check(
  "tandai lunas manual melunasi sisa 100rb",
  o2Settled?.payment_status === "lunas" &&
    Number(o2Settled?.paid_bersih) === 200000,
  JSON.stringify(o2Settled)
);
check(
  "pemasukan sisa 100rb masuk brankas putih",
  (await balance("putih")) === 100000 &&
    (await orderIncomeCount(order2)) === 2 &&
    (await orderIncomeSum(order2, "putih")) === 200000,
  `${await balance("putih")} / ${await orderIncomeCount(order2)}`
);

// ------------------------------------------------------------
// 2. Satu order dengan dua mata uang
// ------------------------------------------------------------
await createDeposit(member2, whiteItem, 150, "Putih 150rb");
await createDeposit(member2, redItem, 100, "Merah 100rb");
const mixedOrder = await createDebtOrder(
  member2,
  [
    { item_id: smgId, quantity: 2, currency: "bersih" },
    { item_id: smgId, quantity: 2, currency: "kotor" },
  ],
  "Hutang campuran 200rb putih + 100rb merah"
);

const payroll3 = await payPayroll(member2, "Campuran", true);
const p3 = await payrollRow(payroll3);
const mixedAfter = await orderRow(mixedOrder);

check(
  "order campuran: putih 150rb dan merah 100rb terpotong",
  Number(p3?.total_amount) === 250000 &&
    Number(p3?.debt_offset_putih) === 150000 &&
    Number(p3?.debt_offset_kotor) === 100000,
  JSON.stringify(p3)
);
check(
  "order campuran tetap hutang karena sisa putih 50rb",
  mixedAfter?.payment_status === "hutang" &&
    Number(mixedAfter?.paid_bersih) === 150000 &&
    Number(mixedAfter?.paid_kotor) === 100000,
  JSON.stringify(mixedAfter)
);
check(
  "saldo putih dan merah tetap 0 untuk potongan campuran",
  (await balance("putih")) === 100000 && // saldo member1 sebelumnya 100rb
    (await balance("merah")) === -100000,
  `${await balance("putih")} / ${await balance("merah")}`
);

// Sisa putih 50rb dilunasi manual.
await setUser(waka);
await db.query("select public.settle_order_payment($1)", [mixedOrder]);
await reset();
const mixedSettled = await orderRow(mixedOrder);
check(
  "pelunasan manual sisa campuran melunasi order",
  mixedSettled?.payment_status === "lunas" &&
    Number(mixedSettled?.paid_bersih) === 200000 &&
    Number(mixedSettled?.paid_kotor) === 100000,
  JSON.stringify(mixedSettled)
);
check(
  "pemasukan sisa putih 50rb masuk brankas",
  (await balance("putih")) === 150000,
  String(await balance("putih"))
);
check(
  "pemasukan order campuran per akun tepat",
  (await orderIncomeSum(mixedOrder, "putih")) === 200000 &&
    (await orderIncomeSum(mixedOrder, "merah")) === 100000
);

// ------------------------------------------------------------
// 3. Opsi p_offset_debt = false, lalu default true
// ------------------------------------------------------------
await createDeposit(member3, whiteItem, 100, "Putih 100rb");
const order3 = await createDebtOrder(
  member3,
  [{ item_id: smgId, quantity: 1, currency: "bersih" }],
  "Hutang putih 100rb"
);

const payroll4 = await payPayroll(member3, "Tanpa potong", false);
const p4 = await payrollRow(payroll4);
const o3AfterOptOut = await orderRow(order3);
check(
  "opsi tanpa potong: offset 0 dan order tetap hutang",
  Number(p4?.total_amount) === 100000 &&
    Number(p4?.debt_offset_putih) === 0 &&
    Number(p4?.debt_offset_kotor) === 0 &&
    o3AfterOptOut?.payment_status === "hutang" &&
    Number(o3AfterOptOut?.paid_bersih) === 0,
  `${JSON.stringify(p4)} / ${JSON.stringify(o3AfterOptOut)}`
);
check(
  "opsi tanpa potong: brankas putih turun 100rb tunai",
  (await balance("putih")) === 50000,
  String(await balance("putih"))
);

await createDeposit(member3, whiteItem, 60, "Putih 60rb");
const payroll5 = await payPayroll(member3, null, undefined); // 3 argumen -> default true
const p5 = await payrollRow(payroll5);
const o3AfterDefault = await orderRow(order3);
check(
  "panggilan 3 argumen memakai default potong otomatis",
  Number(p5?.total_amount) === 60000 &&
    Number(p5?.debt_offset_putih) === 60000 &&
    o3AfterDefault?.payment_status === "hutang" &&
    Number(o3AfterDefault?.paid_bersih) === 60000,
  `${JSON.stringify(p5)} / ${JSON.stringify(o3AfterDefault)}`
);
check(
  "brankas putih tetap 50rb (potongan 60rb = pengeluaran 60rb)",
  (await balance("putih")) === 50000,
  String(await balance("putih"))
);

// ------------------------------------------------------------
// 4. Mata uang berbeda tidak saling memotong
// ------------------------------------------------------------
await createDeposit(member4, whiteItem, 100, "Putih 100rb");
const redDebt = await createDebtOrder(
  member4,
  [{ item_id: smgId, quantity: 1, currency: "kotor" }],
  "Hutang merah 50rb"
);
const payroll6 = await payPayroll(member4, "Beda mata uang", true);
const p6 = await payrollRow(payroll6);
const redDebtAfter = await orderRow(redDebt);
check(
  "pendapatan putih tidak memotong hutang merah",
  Number(p6?.debt_offset_putih) === 0 &&
    Number(p6?.debt_offset_kotor) === 0 &&
    redDebtAfter?.payment_status === "hutang" &&
    Number(redDebtAfter?.paid_kotor) === 0,
  `${JSON.stringify(p6)} / ${JSON.stringify(redDebtAfter)}`
);
check(
  "brankas putih turun 100rb, merah tetap -100rb",
  (await balance("putih")) === -50000 &&
    (await balance("merah")) === -100000,
  `${await balance("putih")} / ${await balance("merah")}`
);

// ------------------------------------------------------------
// 5. Batas aman
// ------------------------------------------------------------
await setUser(member1);
await expectError(
  "anggota tidak dapat memanggil pay_payroll",
  () => db.query("select public.pay_payroll($1, null, null, true)", [member2]),
  "izin"
);
await reset();
await setUser(waka);
await expectError(
  "waka tidak dapat membayar pendapatan sendiri",
  () => db.query("select public.pay_payroll($1, null, null, true)", [waka]),
  "sendiri"
);
await reset();

console.log(
  failures === 0
    ? "\nPOTONG HUTANG PAYROLL LULUS"
    : `\nPOTONG HUTANG PAYROLL GAGAL - ${failures}`
);
process.exit(failures === 0 ? 0 : 1);
