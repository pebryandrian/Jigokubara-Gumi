import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const db = new PGlite();
let failures = 0;

function check(name, condition, extra = "") {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition ? "" : ` ${extra}`}`);
  if (!condition) failures += 1;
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
  do $$
  begin
    if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
  end $$;
  grant usage on schema public to anon, authenticated;
`);

const migrationDir = path.join(root, "supabase/migrations");
const files = fs.readdirSync(migrationDir).sort();
const runAll = async () => {
  for (const file of files) {
    await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
  }
};

await runAll();
check("kondisi awal 65 barang", (await scalar("select count(*)::int from public.items")) === 65);

// ------------------------------------------------------------
// Simulasikan database rusak: kategori lama + duplikat
// ------------------------------------------------------------
await db.exec(`
  insert into public.categories (name, description, sort_order)
  values ('Hasil Jewelry', 'Barang bernilai tinggi hasil rampasan.', 3)
  on conflict do nothing;
`);

const prepareId = await scalar("select id from public.categories where name = 'Prepare'");
const haramId = await scalar("select id from public.categories where name = 'Barang Haram'");
const jewelryId = await scalar("select id from public.categories where name = 'Hasil Jewelry'");

// Duplikat "Peluru 7.62x39" di Barang Haram (sisa seed lama)
await db.query(
  `insert into public.items (category_id, name, unit, currency)
   values ($1, 'Peluru 7.62x39', 'pcs', 'bersih')`,
  [haramId]
);
// Duplikat Rolex di Hasil Jewelry
await db.query(
  `insert into public.items (category_id, name, unit, currency)
   values ($1, 'Rolex', 'pcs', 'bersih')`,
  [jewelryId]
);
// Duplikat dengan nama beda kapital
await db.query(
  `insert into public.items (category_id, name, unit, currency)
   values ($1, 'thermite', 'pcs', 'bersih')`,
  [haramId]
);

check("kondisi rusak punya duplikat", (await scalar(`
  select count(*)::int from (
    select lower(btrim(name)) from public.items group by 1 having count(*) > 1
  ) dup
`)) >= 3);

// ------------------------------------------------------------
// Jalankan bundel perbaikan
// ------------------------------------------------------------
await runAll();

check(
  "duplikat dibersihkan",
  (await scalar(`
    select count(*)::int from (
      select lower(btrim(name)) from public.items group by 1 having count(*) > 1
    ) dup
  `)) === 0
);
check(
  "jumlah barang kembali 65",
  (await scalar("select count(*)::int from public.items")) === 65,
  String(await scalar("select count(*)::int from public.items"))
);
check(
  "kategori Hasil Jewelry dihapus",
  (await scalar(
    "select count(*)::int from public.categories where lower(btrim(name)) = 'hasil jewelry'"
  )) === 0
);
check(
  "kategori final tepat 5",
  (await scalar("select count(*)::int from public.categories")) === 5
);
check(
  "distribusi kategori 19 Prepare / 12 Haram",
  (await scalar("select count(*)::int from public.items where category_id = $1", [prepareId])) === 19 &&
    (await scalar("select count(*)::int from public.items where category_id = $1", [haramId])) === 12
);
check(
  "Rolex di Barang Haram",
  (await scalar(`
    select c.name from public.items i join public.categories c on c.id = i.category_id
    where lower(btrim(i.name)) = 'rolex'
  `)) === "Barang Haram"
);

// Duplikat yang punya riwayat stok tidak boleh dihapus
await db.query(
  `insert into public.items (category_id, name, unit, currency)
   values ($1, 'Barang Unik', 'pcs', 'bersih')`,
  [haramId]
);
const uniqueId = await scalar("select id from public.items where name = 'Barang Unik'");
await db.query(
  `insert into public.stock_movements (item_id, movement_type, quantity, note)
   values ($1, 'restock', 5, 'Uji riwayat')`,
  [uniqueId]
);
await runAll();
check(
  "barang dengan riwayat tetap utuh",
  (await scalar("select count(*)::int from public.items where id = $1", [uniqueId])) === 1 &&
    (await scalar(
      "select count(*)::int from public.stock_movements where item_id = $1",
      [uniqueId]
    )) === 1
);

await db.close();
if (failures) {
  console.error(`${failures} PENGUJIAN GAGAL`);
  process.exit(1);
}
console.log("REPARASI KATEGORI LULUS");
