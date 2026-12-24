// Uji pembentuk ekspor CSV, Excel (.xlsx), dan PDF tanpa database.
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { buildCsvRows, exportFilename } from "../src/lib/csv.ts";
import {
  EXPORT_FORMATS,
  EXPORT_FORMAT_LABELS,
  isExportFormat,
} from "../src/lib/export-format.ts";
import { buildXlsx, safeSheetName } from "../src/lib/xlsx.ts";
import { buildPdf, PDF_MAX_ROWS } from "../src/lib/pdf.ts";

let checks = 0;

async function check(name, fn) {
  await fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

function unzip(buffer) {
  const entries = new Map();
  let offset = 0;

  while (
    offset + 30 <= buffer.length &&
    buffer.readUInt32LE(offset) === 0x04034b50
  ) {
    const flags = buffer.readUInt16LE(offset + 6);
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const size = buffer.readUInt32LE(offset + 22);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);

    assert.equal(flags & 0x0800, 0x0800, "flag UTF-8");
    const name = buffer
      .subarray(offset + 30, offset + 30 + nameLength)
      .toString("utf8");
    const start = offset + 30 + nameLength + extraLength;
    const compressed = buffer.subarray(start, start + compressedSize);
    const data = method === 8 ? inflateRawSync(compressed) : compressed;

    assert.equal(data.length, size, `ukuran ${name}`);
    entries.set(name, data.toString("utf8"));
    offset = start + compressedSize;
  }

  assert.equal(buffer.readUInt32LE(offset), 0x02014b50, "central directory");
  assert.equal(
    buffer.readUInt32LE(buffer.length - 22),
    0x06054b50,
    "end of central directory"
  );

  return entries;
}

const sampleTable = {
  baseName: "uji",
  title: "Uji Ekspor",
  sheetName: 'Uji "Sheet"',
  headers: ["Nama", "Nilai", "Aktif", "Catatan"],
  rows: [
    ["=1+1", -1500, true, "A & B < C > D"],
    ['Pak "A"', 1234.5, false, null],
    ["baris\nbaru", 0, "teks", "kontrol\u0001aman"],
  ],
};

await check("format ekspor dikenali dan labelnya benar", () => {
  assert.deepEqual([...EXPORT_FORMATS], ["csv", "xlsx", "pdf"]);
  assert.equal(isExportFormat("csv"), true);
  assert.equal(isExportFormat("xlsx"), true);
  assert.equal(isExportFormat("pdf"), true);
  assert.equal(isExportFormat("xls"), false);
  assert.equal(isExportFormat(""), false);
  assert.deepEqual(EXPORT_FORMAT_LABELS, {
    csv: "CSV",
    xlsx: "Excel",
    pdf: "PDF",
  });
});

await check("buildCsvRows mempertahankan angka mentah dan teks aman", () => {
  const csv = buildCsvRows(
    ["Nama", "Nilai"],
    [
      ["=1+1", -1500],
      ["Biasa", 1_234_567],
    ]
  );

  assert.equal(
    csv,
    "Nama,Nilai\r\n'=1+1,-1500\r\nBiasa,1234567"
  );
});

await check("exportFilename memakai ekstensi sesuai format", () => {
  const date = new Date("2026-12-11T05:00:00Z");

  assert.equal(
    exportFilename("stok brankas/2026", "xlsx", date),
    "stok-brankas-2026-2026-12-11.xlsx"
  );
  assert.equal(
    exportFilename("audit-log", "pdf", date),
    "audit-log-2026-12-11.pdf"
  );
  assert.equal(
    exportFilename("transaksi", "csv", date),
    "transaksi-2026-12-11.csv"
  );
});

await check("safeSheetName membersihkan karakter terlarang", () => {
  assert.equal(safeSheetName("A/B:C*D?E[F]G"), "A B C D E F G");
  assert.equal(safeSheetName("x".repeat(50)).length, 31);
  assert.equal(safeSheetName("   "), "Data");
});

await check("XLSX berisi bagian wajib dan data bertipe benar", () => {
  const buffer = buildXlsx(sampleTable, new Date("2026-12-11T05:00:00Z"));
  assert.equal(buffer.readUInt32LE(0), 0x04034b50);

  const entries = unzip(buffer);
  for (const name of [
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
    "xl/_rels/workbook.xml.rels",
    "xl/styles.xml",
    "xl/worksheets/sheet1.xml",
  ]) {
    assert.ok(entries.has(name), `bagian ${name}`);
    assert.ok(
      entries.get(name).startsWith('<?xml version="1.0"'),
      `XML ${name}`
    );
  }

  const workbook = entries.get("xl/workbook.xml");
  assert.ok(workbook.includes('name="Uji &quot;Sheet&quot;"'));

  const sheet = entries.get("xl/worksheets/sheet1.xml");
  assert.ok(sheet.includes('<autoFilter ref="A1:D4"/>'));
  assert.ok(sheet.includes('<c r="A1" s="1"'));
  assert.ok(sheet.includes(">=1+1</t>"));
  assert.ok(!sheet.includes("<f>"), "tidak ada rumus");
  assert.ok(sheet.includes("&amp;"));
  assert.ok(sheet.includes("&lt;"));
  assert.ok(sheet.includes("&gt;"));
  assert.ok(sheet.includes("<v>-1500</v>"));
  assert.ok(sheet.includes("t=\"b\"><v>1</v>"));
  assert.ok(sheet.includes("kontrolaman"), "karakter kontrol dibuang");
});

await check("XLSX memotong teks sel di atas 32.767 karakter", () => {
  const buffer = buildXlsx({
    baseName: "uji",
    title: "Uji Panjang",
    sheetName: "Uji",
    headers: ["Catatan"],
    rows: [["x".repeat(33_000)]],
  });
  const sheet = unzip(buffer).get("xl/worksheets/sheet1.xml");

  assert.ok(sheet.includes("x".repeat(32_767)));
  assert.ok(!sheet.includes("x".repeat(32_768)));
});

await check("PDF valid dengan judul dan satu halaman", async () => {
  const bytes = await buildPdf(
    sampleTable,
    new Date("2026-12-24T07:30:00Z")
  );

  assert.equal(
    Buffer.from(bytes.subarray(0, 5)).toString("latin1"),
    "%PDF-"
  );

  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.equal(pdf.getTitle(), "Uji Ekspor");
});

await check("PDF aman untuk karakter di luar WinAnsi", async () => {
  const bytes = await buildPdf(
    {
      baseName: "uji",
      title: "Uji Karakter",
      sheetName: "Uji",
      headers: ["Nama", "Nilai", "Aktif"],
      rows: [
        ["Rp 1.500 – Café ☕ 中文", 1_500_000, true],
        ["Baris\nbaru", -2500, false],
      ],
    },
    new Date("2026-12-24T07:30:00Z")
  );
  const pdf = await PDFDocument.load(bytes);

  assert.equal(pdf.getPageCount(), 1);
});

await check("PDF panjang terbagi ke beberapa halaman", async () => {
  const headers = [
    "Nama",
    "Kategori",
    "Jumlah",
    "Nilai",
    "Catatan",
    "Waktu",
    "Status",
    "Lokasi",
    "Kota",
    "Keterangan",
  ];
  const rows = Array.from({ length: 120 }, (_, index) => [
    `Barang ${index + 1}`,
    `Kategori ${index % 5}`,
    index + 1,
    (index + 1) * 1500,
    "Catatan singkat",
    "2026-12-24 10:00",
    "Aktif",
    "Cabang",
    "Kota",
    "Selesai",
  ]);
  const bytes = await buildPdf({
    baseName: "uji",
    title: "Uji Banyak Baris",
    sheetName: "Uji",
    headers,
    rows,
  });
  const pdf = await PDFDocument.load(bytes);

  assert.ok(pdf.getPageCount() >= 2);
  assert.equal(PDF_MAX_ROWS, 2000);
});

console.log(`\nEKSPOR LULUS — ${checks} pemeriksaan`);
