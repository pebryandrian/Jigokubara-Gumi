// Uji pembentuk CSV tanpa database.
// Node 26 menjalankan berkas TypeScript langsung (type stripping),
// jadi helper produksi di src/lib/csv.ts diuji apa adanya.
import assert from "node:assert/strict";
import {
  buildCsv,
  csvFilename,
  csvResponse,
} from "../src/lib/csv.ts";

let checks = 0;

async function check(name, fn) {
  await fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

await check("header dan baris dipisah koma serta CRLF", () => {
  const csv = buildCsv(
    [
      { label: "Nama", value: (row) => row.name },
      { label: "Jumlah", value: (row) => row.quantity },
    ],
    [{ name: "Bulu Ayam", quantity: 10 }]
  );

  assert.equal(csv, "Nama,Jumlah\r\nBulu Ayam,10");
});

await check("sel kosong untuk null dan undefined", () => {
  const csv = buildCsv(
    [
      { label: "A", value: () => null },
      { label: "B", value: () => undefined },
    ],
    [{}]
  );

  assert.equal(csv, "A,B\r\n,");
});

await check("koma, kutip, dan baris baru dibungkus kutip ganda", () => {
  const csv = buildCsv(
    [{ label: "Catatan", value: (row) => row.note }],
    [
      { note: 'Paket "A", isi 21 emas' },
      { note: "baris satu\nbaris dua" },
    ]
  );

  assert.equal(
    csv,
    'Catatan\r\n"Paket ""A"", isi 21 emas"\r\n"baris satu\nbaris dua"'
  );
});

await check("nilai berawalan formula diberi apostrof", () => {
  const csv = buildCsv(
    [{ label: "Nama", value: (row) => row.name }],
    [{ name: "=1+1" }, { name: "+62812" }, { name: "@user" }]
  );

  assert.equal(csv, "Nama\r\n'=1+1\r\n'+62812\r\n'@user");
});

await check("angka negatif tetap terbaca sebagai angka", () => {
  const csv = buildCsv(
    [{ label: "Nominal", value: (row) => row.amount }],
    [{ amount: -1500 }, { amount: -0.5 }]
  );

  assert.equal(csv, "Nominal\r\n-1500\r\n-0.5");
});

await check("teks berawalan tanda hubung tetap diamankan", () => {
  const csv = buildCsv(
    [{ label: "Nama", value: (row) => row.name }],
    [{ name: "-cmd|' /C calc'!A0" }]
  );

  assert.equal(csv, "Nama\r\n'-cmd|' /C calc'!A0");
});

await check("response CSV memakai BOM, tipe, dan nama berkas", () => {
  const response = csvResponse("transaksi-2026-12-11.csv", "A,B\r\n1,2");

  assert.equal(response.headers.get("Content-Type"), "text/csv; charset=utf-8");
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="transaksi-2026-12-11.csv"'
  );
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

await check("BOM UTF-8 ada di awal isi berkas", async () => {
  const response = csvResponse("uji.csv", "A\r\n1");
  const bytes = new Uint8Array(await response.arrayBuffer());

  assert.deepEqual(
    Array.from(bytes.slice(0, 3)),
    [0xef, 0xbb, 0xbf],
    "tiga byte BOM UTF-8"
  );
  assert.equal(new TextDecoder().decode(bytes.slice(3)), "A\r\n1");
});

await check("nama berkas dibersihkan dan diberi tanggal", () => {
  assert.equal(
    csvFilename("stok brankas/2026", new Date("2026-12-11T05:00:00Z")),
    "stok-brankas-2026-2026-12-11.csv"
  );
  assert.equal(
    csvFilename("audit-log", new Date("2026-01-02T05:00:00Z")),
    "audit-log-2026-01-02.csv"
  );
});

console.log(`\nCSV LULUS — ${checks} pemeriksaan`);
