// Uji konversi data lama (paket/clip) menjadi pcs pada migrasi 0032–0033.
//
// Berbeda dengan db-test yang menjalankan semua migrasi di database kosong,
// skrip ini berhenti di 0031, mengisi data bergaya lama (stok 55 paket,
// setoran 2 paket, order 2 paket), baru menjalankan 0032–0033 dan memeriksa
// hasil konversinya.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const db = new PGlite();

let checks = 0;

async function scalar(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows[0] ? Object.values(result.rows[0])[0] : undefined;
}

async function setUser(id) {
  await db.exec(
    `select set_config('request.jwt.claims', '${JSON.stringify({ sub: id, role: "authenticated" })}', false);`
  );
  await db.exec("set role authenticated;");
}

async function reset() {
  await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
}

// Skema auth tiruan, sama seperti db-test.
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

// Migrasi 0001–0031 saja (kondisi sebelum stok diubah ke pcs).
const migrationDir = path.join(root, "supabase/migrations");
const files = fs
  .readdirSync(migrationDir)
  .sort()
  .filter((file) => file < "20261210003200_stock_in_pcs.sql");

for (const file of files) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
}
console.log(`OK    ${files.length} migrasi lama dijalankan`);

// Anggota aktif untuk menguji RPC.
const member = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
await db.query(
  "insert into auth.users (id, email) values ($1, $2)",
  [member, "uji.pcs@jigokubara.test"]
);
// Trigger auth.users membuat profil pending; aktifkan dan beri jabatan.
await db.query(
  `update public.profiles
   set ic_name = 'Uji Pcs',
       username = 'uji_pcs',
       status = 'active',
       rank_id = (select id from public.ranks where name = 'Aniki'),
       approved_at = now()
   where id = $1`,
  [member]
);

// Barang uji yang bisa dijual, harga per paket 100 pcs.
const ujiId = await scalar(`
  insert into public.items (
    category_id, name, subcategory, unit, pack_contents,
    sell_price, currency, min_stock, requires_deposit, is_sellable, is_active, sort_order
  )
  values (
    (select id from public.categories where name = 'Prepare'),
    'Uji Paket', 'Senjata', 'paket', '100 Pcs',
    15000, 'bersih', 0, false, true, true, 99
  )
  returning id
`);

const buluId = await scalar(
  "select id from public.items where name = 'Bulu Ayam'"
);

// Data bergaya lama: semuanya dalam paket.
await db.query(
  "insert into public.stock_movements (item_id, movement_type, quantity, note) values ($1, 'restock', 55, 'stok lama')",
  [buluId]
);
await db.query(
  `insert into public.deposits (
     user_id, item_id, quantity, unit_price, value, status,
     period_start, period_end, payment_status
   ) values ($1, $2, 2, 15000, 30000, 'diverifikasi', '2026-12-07', '2026-12-13', 'hutang')`,
  [member, buluId]
);
const oldOrderId = await scalar(
  `insert into public.orders (user_id, status, total_bersih, total_kotor)
   values ($1, 'selesai', 30000, 0) returning id`,
  [member]
);
await db.query(
  `insert into public.order_items (
     order_id, item_id, item_name, unit, quantity,
     price_snapshot, currency_snapshot, subtotal
   ) values ($1, $2, 'Uji Paket', 'paket', 2, 15000, 'bersih', 30000)`,
  [oldOrderId, ujiId]
);
await db.query(
  `insert into public.deposit_rules (item_id, target_quantity, period, is_active)
   values ($1, 5, 'mingguan', true)`,
  [buluId]
);
await db.query("update public.items set min_stock = 3 where id = $1", [buluId]);

// Sekarang jalankan migrasi pcs.
for (const file of [
  "20261210003200_stock_in_pcs.sql",
  "20261210003300_stock_in_pcs_rpc.sql",
]) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
}
console.log("OK    migrasi 0032–0033 dijalankan");

await (async () => {
  const value = await scalar(
    "select quantity from public.stock_movements where item_id = $1",
    [buluId]
  );
  assert.equal(value, 5500);
})();
checks += 1;
console.log("PASS  riwayat stok 55 paket menjadi 5.500 pcs");

await (async () => {
  const row = await db.query(
    "select quantity, unit_price, value from public.deposits"
  );
  assert.equal(row.rows[0].quantity, 200);
  assert.equal(Number(row.rows[0].unit_price), 15000);
  assert.equal(Number(row.rows[0].value), 30000);
})();
checks += 1;
console.log("PASS  setoran 2 paket menjadi 200 pcs, nilai tetap 30.000");

await (async () => {
  const row = await db.query(
    "select quantity, price_snapshot, subtotal from public.order_items"
  );
  assert.equal(row.rows[0].quantity, 200);
  assert.equal(Number(row.rows[0].price_snapshot), 15000);
  assert.equal(Number(row.rows[0].subtotal), 30000);
})();
checks += 1;
console.log("PASS  order 2 paket menjadi 200 pcs, subtotal tetap 30.000");

await (async () => {
  assert.equal(
    await scalar("select target_quantity from public.deposit_rules"),
    500
  );
  assert.equal(
    await scalar("select min_stock from public.items where id = $1", [buluId]),
    300
  );
})();
checks += 1;
console.log("PASS  target setoran 5 paket → 500 pcs, ambang 3 → 300 pcs");

await (async () => {
  const row = await db.query(
    `select physical_stock, available_pcs, pack_size, stock_value
     from public.item_stock where id = $1`,
    [buluId]
  );
  assert.equal(row.rows[0].physical_stock, 5500);
  assert.equal(row.rows[0].available_pcs, 5500);
  assert.equal(row.rows[0].pack_size, 100);
  assert.equal(Number(row.rows[0].stock_value), 825000);
})();
checks += 1;
console.log("PASS  view stok: 5.500 pcs, nilai 825.000");

// Stok untuk barang uji, lalu order 250 pcs (2,5 paket).
await db.query(
  "insert into public.stock_movements (item_id, movement_type, quantity, note) values ($1, 'restock', 1000, 'uji')",
  [ujiId]
);

await setUser(member);
const newOrderId = await scalar(
  "select public.create_order($1::jsonb, 'Uji pcs', null)",
  [JSON.stringify([{ item_id: ujiId, quantity: 250 }])]
);
await reset();

await (async () => {
  const row = await db.query(
    "select quantity, subtotal from public.order_items where order_id = $1",
    [newOrderId]
  );
  assert.equal(row.rows[0].quantity, 250);
  assert.equal(Number(row.rows[0].subtotal), 37500);
  assert.equal(
    Number(
      await scalar("select total_bersih from public.orders where id = $1", [
        newOrderId,
      ])
    ),
    37500
  );
})();
checks += 1;
console.log("PASS  order 250 pcs = 2,5 paket = 37.500");

await setUser(member);
const newDepositId = await scalar(
  "select public.submit_deposit($1, 250, 'Uji pcs')",
  [buluId]
);
await reset();

await (async () => {
  const row = await db.query(
    "select quantity, value from public.deposits where id = $1",
    [newDepositId]
  );
  assert.equal(row.rows[0].quantity, 250);
  assert.equal(Number(row.rows[0].value), 37500);
})();
checks += 1;
console.log("PASS  setoran 250 pcs = 2,5 paket = 37.500");

await db.close();
console.log(`\nKONVERSI PCS LULUS — ${checks} pemeriksaan`);
