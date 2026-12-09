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
for (const file of fs.readdirSync(migrationDir).sort()) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
  console.log(`OK    migrasi ${file}`);
}

// Seed idempotent
const seed = fs.readFileSync(path.join(root, "supabase/seed.sql"), "utf8");
await db.exec(seed);
await db.exec(seed);
check("seed.sql idempoten (15 permission)", (await scalar("select count(*)::int from public.permissions")) === 15);
check("seed.sql idempoten (rank mapping)", (await scalar("select count(*)::int from public.rank_permissions")) === 28);

const email = "boss@test.local";
const id = "99999999-9999-4999-8999-999999999999";
await db.query(
  `insert into auth.users (id, email, raw_user_meta_data) values ($1,$2,'{"ic_name":"Boss Pertama","username":"boss"}')`,
  [id, email]
);
check("profil awal pending", (await scalar("select status::text from public.profiles where id=$1", [id])) === "pending");

const bootstrap = fs
  .readFileSync(path.join(root, "supabase/bootstrap_oyabun.sql"), "utf8")
  .replace(
    "v_email text := 'ganti-email@example.com';",
    `v_email text := '${email}';`
  );

await db.exec(bootstrap);

check("bootstrap mengaktifkan akun", (await scalar("select status::text from public.profiles where id=$1", [id])) === "active");
check(
  "bootstrap memberi rank Oyabun",
  (await scalar(`
    select r.name from public.profiles p join public.ranks r on r.id=p.rank_id where p.id=$1
  `, [id])) === "Oyabun"
);
check(
  "bootstrap menulis activity log",
  (await scalar("select count(*)::int from public.activity_logs where action='bootstrap.oyabun' and entity_id=$1", [id])) === 1
);

// Bootstrap dijalankan dua kali harus aman
await db.exec(bootstrap);
check(
  "bootstrap idempoten",
  (await scalar("select count(*)::int from public.activity_logs where action='bootstrap.oyabun'")) === 2
);

// Simulasikan akses Oyabun sesudah bootstrap
await db.exec(`select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated"}', false); set role authenticated;`);
check("Oyabun bisa membaca semua profil", (await scalar("select count(*)::int from public.profiles")) === 1);
check("Oyabun lolos has_permission audit.read", (await scalar("select public.has_permission('audit.read')")) === true);
await db.exec("reset role;");

await db.close();
if (failures) {
  console.error(`${failures} PENGUJIAN GAGAL`);
  process.exit(1);
}
console.log("BOOTSTRAP & SEED LULUS");