// Uji perhitungan stok pcs tanpa database.
// Node 26 menjalankan berkas TypeScript langsung (type stripping).
import assert from "node:assert/strict";
import {
  STOCK_UNIT_LABEL,
  bundleAvailability,
  packEquivalent,
  packSizeFromContents,
  proportionalAmount,
  safePackSize,
} from "../src/lib/stock-core.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("satuan stok selalu Pcs", () => {
  assert.equal(STOCK_UNIT_LABEL, "Pcs");
});

check("isi paket dibaca dari pack_contents", () => {
  assert.equal(packSizeFromContents("100 Pcs"), 100);
  assert.equal(packSizeFromContents("100 pcs"), 100);
  assert.equal(packSizeFromContents("50pcs"), 50);
  assert.equal(packSizeFromContents(" 36 Pcs "), 36);
});

check("tanpa isi paket dianggap 1 pcs", () => {
  assert.equal(packSizeFromContents(null), 1);
  assert.equal(packSizeFromContents(undefined), 1);
  assert.equal(packSizeFromContents(""), 1);
  assert.equal(packSizeFromContents("21 Emas, 42 Besi"), 1);
});

check("pack_size tidak valid jatuh ke 1", () => {
  assert.equal(safePackSize(0), 1);
  assert.equal(safePackSize(-5), 1);
  assert.equal(safePackSize(null), 1);
  assert.equal(safePackSize(Number.NaN), 1);
  assert.equal(safePackSize(16), 16);
});

check("nilai proporsional per paket", () => {
  // Rp15.000 per paket isi 100 pcs.
  assert.equal(proportionalAmount(15000, 100, 100), 15000);
  assert.equal(proportionalAmount(15000, 250, 100), 37500);
  assert.equal(proportionalAmount(15000, 1, 100), 150);
  assert.equal(proportionalAmount(2000, 1500, 100), 30000);
});

check("nilai proporsional untuk satuan pcs", () => {
  assert.equal(proportionalAmount(80000, 2, 1), 160000);
  assert.equal(proportionalAmount(1000, 3, 1), 3000);
});

check("harga kosong menghasilkan null", () => {
  assert.equal(proportionalAmount(null, 10, 100), null);
  assert.equal(proportionalAmount(undefined, 10, 100), null);
});

check("pembulatan dua desimal", () => {
  // Rp15.000 / 16 pcs = 937,5 per pcs.
  assert.equal(proportionalAmount(15000, 1, 16), 937.5);
  assert.equal(proportionalAmount(15000, 3, 16), 2812.5);
});

check("paket setara boleh pecahan", () => {
  assert.equal(packEquivalent(500, 100), 5);
  assert.equal(packEquivalent(250, 100), 2.5);
  assert.equal(packEquivalent(1, 100), 0.01);
  assert.equal(packEquivalent(7, 1), 7);
});

check("nilai stok = stok pcs / isi paket × harga", () => {
  // 5.500 pcs Bulu Ayam @ Rp15.000/paket isi 100 = Rp825.000.
  assert.equal(proportionalAmount(15000, 5500, 100), 825000);
});

check("ketersediaan paket = komponen paling langka", () => {
  // PAKET PYTHON: PYTHON 1, Magnum 50, Medium Armor 2.
  assert.equal(
    bundleAvailability([
      { quantity: 1, available_stock: 3 },
      { quantity: 50, available_stock: 200 },
      { quantity: 2, available_stock: 6 },
    ]),
    3
  );
  // Magnum tinggal 120 → hanya 2 paket.
  assert.equal(
    bundleAvailability([
      { quantity: 1, available_stock: 3 },
      { quantity: 50, available_stock: 120 },
      { quantity: 2, available_stock: 6 },
    ]),
    2
  );
});

check("paket tanpa stok komponen tidak tersedia", () => {
  assert.equal(
    bundleAvailability([
      { quantity: 1, available_stock: 0 },
      { quantity: 2, available_stock: 10 },
    ]),
    0
  );
  assert.equal(bundleAvailability([]), 0);
});

check("kebutuhan nol tidak membuat paket tak terbatas", () => {
  assert.equal(
    bundleAvailability([{ quantity: 0, available_stock: 99 }]),
    0
  );
});

console.log(`\nSTOK LULUS — ${checks} pemeriksaan`);
