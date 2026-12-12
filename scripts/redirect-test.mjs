// Uji validasi tujuan pengalihan setelah masuk (`next`).
// Node 26 menjalankan berkas TypeScript langsung (type stripping).
import assert from "node:assert/strict";
import { safeNextPath } from "../src/lib/redirect.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("path internal diterima", () => {
  assert.equal(safeNextPath("/persetujuan"), "/persetujuan");
});

check("query string ikut dipertahankan", () => {
  assert.equal(
    safeNextPath("/persetujuan?tab=withdraw&sub=hutang"),
    "/persetujuan?tab=withdraw&sub=hutang"
  );
});

check("kosong memakai fallback", () => {
  assert.equal(safeNextPath(null), null);
  assert.equal(safeNextPath(undefined), null);
  assert.equal(safeNextPath(""), null);
  assert.equal(safeNextPath(null, "/dashboard"), "/dashboard");
});

check("alamat luar ditolak", () => {
  assert.equal(safeNextPath("https://jahat.example"), null);
  assert.equal(safeNextPath("http://jahat.example/login"), null);
  assert.equal(safeNextPath("javascript:alert(1)"), null);
  assert.equal(safeNextPath("jahat.example"), null);
});

check("protokol-relatif ditolak", () => {
  assert.equal(safeNextPath("//jahat.example"), null);
  assert.equal(safeNextPath("//jahat.example/path"), null);
  assert.equal(safeNextPath("/\\jahat.example"), null);
});

check("karakter kontrol ditolak", () => {
  assert.equal(safeNextPath("/dash\u0000board"), null);
  assert.equal(safeNextPath("/dash\u007fboard"), null);
});

check("spasi/newline di tepi dirapikan", () => {
  assert.equal(safeNextPath("  /brankas  "), "/brankas");
  assert.equal(safeNextPath("/dashboard\n"), "/dashboard");
});

check("fallback ikut divalidasi saat dipakai", () => {
  assert.equal(safeNextPath("https://jahat.example", "/dashboard"), "/dashboard");
});

console.log(`\nPENGALIHAN LULUS — ${checks} pemeriksaan`);
