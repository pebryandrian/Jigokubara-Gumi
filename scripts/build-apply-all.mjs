// Menggabungkan seluruh migrasi menjadi satu berkas untuk SQL Editor Supabase.
// Jalankan: node scripts/build-apply-all.mjs
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const migrationDir = path.join(root, "supabase/migrations");
const target = path.join(root, "supabase/apply_all.sql");

const files = fs
  .readdirSync(migrationDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

const parts = [
  "-- ============================================================",
  "-- Jigokubara-Gumi — bundel migrasi (dibuat otomatis)",
  "-- Jalankan seluruh berkas ini di Supabase SQL Editor.",
  "-- Aman dijalankan ulang: seluruh pernyataan bersifat idempoten.",
  "-- ============================================================",
  "",
];

for (const file of files) {
  const sql = fs.readFileSync(path.join(migrationDir, file), "utf8");
  parts.push(`-- >>>>>>>>>> ${file} >>>>>>>>>>`);
  parts.push(sql.trimEnd());
  parts.push(`-- <<<<<<<<<< ${file} <<<<<<<<<<`);
  parts.push("");
}

const output = parts.join("\n");
fs.writeFileSync(target, output, { encoding: "utf8" });

// Pastikan tidak ada BOM: PostgreSQL gagal mem-parse "\ufeff".
const bytes = fs.readFileSync(target);
const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
if (hasBom) {
  fs.writeFileSync(target, bytes.subarray(3), { encoding: "utf8" });
}

console.log(`Ditulis: ${target}`);
console.log(`Migrasi: ${files.length} berkas`);
console.log(`Ukuran : ${fs.statSync(target).size} byte`);
