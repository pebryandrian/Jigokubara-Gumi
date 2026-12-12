// Uji migrasi 0036 pada data bergaya lama: ikon amunisi tertukar.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = process.cwd();
const db = new PGlite();
const migrationDir = path.join(root, "supabase/migrations");
const files = fs.readdirSync(migrationDir).sort();

let checks = 0;

async function scalar(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows[0] ? Object.values(result.rows[0])[0] : undefined;
}

// Skema auth tiruan.
await db.exec(`
  create schema if not exists auth;
  create table auth.users (
    id uuid primary key, email text unique,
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

// Jalankan sampai 0035 (keadaan sebelum perbaikan ikon).
for (const file of files.filter((f) => f < "20261210003600")) {
  await db.exec(fs.readFileSync(path.join(migrationDir, file), "utf8"));
}

// Keadaan bug: .44 Magnum memakai ikon senapan, .22 LR kosong.
await db.exec(`
  update public.items set image_path = '/images/item-inventory/ammo-da.webp'
  where name = 'Peluru .44 Magnum';
  update public.items set image_path = null where name = 'Peluru .22 Long Rifle';
`);

const before = {
  magnum: await scalar("select image_path from public.items where name = 'Peluru .44 Magnum'"),
  rifle: await scalar("select image_path from public.items where name = 'Peluru .22 Long Rifle'"),
};
console.log(`Kondisi awal: .44 Magnum=${before.magnum}, .22 LR=${before.rifle ?? "(kosong)"}`);
assert.equal(before.magnum, "/images/item-inventory/ammo-da.webp");
assert.equal(before.rifle, null);
checks += 1;
console.log("PASS  kondisi awal meniru bug (ikon tertukar)");

// Jalankan perbaikan.
await db.exec(
  fs.readFileSync(
    path.join(migrationDir, "20261210003600_ammo_images_fix.sql"),
    "utf8"
  )
);

const after = {
  magnum: await scalar("select image_path from public.items where name = 'Peluru .44 Magnum'"),
  rifle: await scalar("select image_path from public.items where name = 'Peluru .22 Long Rifle'"),
};
assert.equal(after.magnum, "/images/item-inventory/44magnum-ammo.webp");
assert.equal(after.rifle, "/images/item-inventory/ammo-22longrifle.webp");
checks += 1;
console.log("PASS  .44 Magnum memakai 44magnum-ammo.webp");
console.log("PASS  .22 Long Rifle memakai ammo-22longrifle.webp");

// Idempoten.
await db.exec(
  fs.readFileSync(
    path.join(migrationDir, "20261210003600_ammo_images_fix.sql"),
    "utf8"
  )
);
assert.equal(
  await scalar("select image_path from public.items where name = 'Peluru .44 Magnum'"),
  after.magnum
);
assert.equal(
  await scalar("select image_path from public.items where name = 'Peluru .22 Long Rifle'"),
  after.rifle
);
checks += 1;
console.log("PASS  migrasi 0036 idempoten");

// Berkas yang dirujuk benar-benar ada dan tidak identik lagi.
const dir = path.join(root, "public/images/item-inventory");
for (const file of ["44magnum-ammo.webp", "ammo-22longrifle.webp"]) {
  assert.ok(fs.existsSync(path.join(dir, file)), `${file} harus ada`);
}
const magnumBytes = fs.readFileSync(path.join(dir, "44magnum-ammo.webp"));
const rifleBytes = fs.readFileSync(path.join(dir, "ammo-22longrifle.webp"));
assert.notEqual(
  magnumBytes.toString("base64"),
  rifleBytes.toString("base64"),
  "ikon .44 Magnum dan .22 LR tidak boleh sama"
);
checks += 1;
console.log("PASS  kedua berkas ikon ada dan isinya berbeda");

await db.close();
console.log(`\nIKON AMUNISI LULUS — ${checks} pemeriksaan`);
