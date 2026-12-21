// Backup data Supabase ke folder backups/ (JSON per tabel + ringkasan).
//
//   npm run backup            -> backups/2026-12-21_1547/
//   npm run backup -- --batal -> tanpa file, hanya tampilkan jumlah baris
//
// Yang ikut di-backup: seluruh tabel publik (data anggota, transaksi, riwayat)
// kecuali tabel sistem. File auth.users TIDAK ikut (hash sandi bersifat
// rahasia); akun dapat dipulihkan lewat Supabase Auth. Bucket Storage (bukti &
// arsip) juga tidak ikut karena API Storage tidak menyediakan unduhan massal.
//
// Membutuhkan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di
// .env.local. Folder backups/ sudah di-.gitignore.

import fs from "node:fs";
import path from "node:path";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  const fromFile = {};

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const index = trimmed.indexOf("=");
      fromFile[trimmed.slice(0, index).trim()] = trimmed
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }

  return { ...fromFile, ...process.env };
}

const env = loadEnv();
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_ROLE_KEY ?? "";

if (!url || !key) {
  console.error(
    "NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di .env.local."
  );
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--batal");

const headers = { apikey: key, Authorization: `Bearer ${key}` };
const PAGE_SIZE = 1000;

// Tabel yang tidak perlu di-backup (sistem / turunan).
const SKIP = new Set([
  "spatial_ref_sys",
]);

async function fetchPage(table, offset) {
  const target = `${url}/rest/v1/${table}?select=*&limit=${PAGE_SIZE}&offset=${offset}`;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(target, {
        headers: { ...headers, Range: `${offset}-${offset + PAGE_SIZE - 1}`, Prefer: "count=exact" },
      });
      const text = await res.text();
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      let rows;
      try {
        rows = JSON.parse(text);
      } catch {
        throw new Error("respons bukan JSON");
      }
      const range = res.headers.get("content-range") ?? "";
      const total = Number(range.split("/")[1] ?? NaN);
      return { rows, total };
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
}

async function listTables() {
  // Ambil daftar tabel lewat OpenAPI PostgREST (butuh service role).
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(`${url}/rest/v1/`, {
        headers: { ...headers, Accept: "application/openapi+json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const spec = await res.json();
      const tables = Object.keys(spec.definitions ?? {}).filter(
        (name) => !SKIP.has(name) && !name.startsWith("pg_")
      );
      return tables.sort();
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
}

const startedAt = new Date();
const stamp = startedAt
  .toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" })
  .replace(" ", "_")
  .replace(/:/g, "")
  .slice(0, 15);

const outDir = path.join(process.cwd(), "backups", stamp);

const tables = await listTables();
console.log(
  `${dryRun ? "[uji] " : ""}Backup ${tables.length} tabel dari ${url} ...\n`
);

if (!dryRun) fs.mkdirSync(outDir, { recursive: true });

const summary = [];
let errors = 0;

for (const table of tables) {
  try {
    // Beberapa tabel view bisa sangat besar; tetap halaman per 1000 baris.
    let offset = 0;
    const all = [];
    let total = null;

    for (;;) {
      const { rows, total: count } = await fetchPage(table, offset);
      if (Number.isFinite(count)) total = count;
      all.push(...rows);
      if (rows.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
      if (offset > 2_000_000) break;
    }

    if (!dryRun) {
      fs.writeFileSync(
        path.join(outDir, `${table}.json`),
        JSON.stringify(all, null, 1),
        "utf8"
      );
    }
    summary.push({ table, rows: all.length, total });
    console.log(`  ${String(all.length).padStart(6)}  ${table}`);
  } catch (error) {
    errors += 1;
    console.error(`  GAGAL  ${table}: ${error.message}`);
    summary.push({ table, rows: null, error: String(error.message) });
  }
}

// CSV gabungan untuk tabel transaksi utama (mudah dibuka di Excel).
const CSV_TABLES = [
  "profiles",
  "items",
  "stock_movements",
  "orders",
  "order_items",
  "deposits",
  "payrolls",
  "crafting_requests",
  "crafting_recipe_ingredients",
  "crafting_recipes",
  "business_deals",
  "business_deal_items",
  "treasury_transactions",
  "announcements",
  "archive_documents",
  "activity_logs",
  "deposit_rules",
  "organization_settings",
];

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

if (!dryRun) {
  for (const table of CSV_TABLES) {
    const jsonFile = path.join(outDir, `${table}.json`);
    if (!fs.existsSync(jsonFile)) continue;
    let rows;
    try {
      rows = JSON.parse(fs.readFileSync(jsonFile, "utf8"));
    } catch {
      continue;
    }
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const lines = [columns.join(",")];
    for (const row of rows) {
      lines.push(columns.map((column) => csvEscape(row[column])).join(","));
    }
    fs.writeFileSync(path.join(outDir, `${table}.csv`), "\uFEFF" + lines.join("\r\n"), "utf8");
  }
}

const manifest = {
  createdAt: startedAt.toISOString(),
  project: url,
  tables: summary,
  errors,
};

if (!dryRun) {
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8"
  );
  console.log(`\nTersimpan di: ${path.relative(process.cwd(), outDir)}`);
  console.log(
    "Catatan: akun auth (email/sandi) dan berkas Storage (bukti/arsip) tidak ikut di-backup."
  );
}

if (errors > 0) {
  console.error(`\n${errors} tabel gagal di-backup.`);
  process.exit(1);
}

console.log("\nBACKUP SELESAI");
