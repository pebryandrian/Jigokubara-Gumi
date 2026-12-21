// Uji helper tren bulanan (src/lib/trend.ts) tanpa database.
import assert from "node:assert/strict";
import {
  compactAmount,
  jakartaMonthKey,
  monthBuckets,
} from "../src/lib/trend.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("enam bulan terakhir berakhir di bulan berjalan", () => {
  const buckets = monthBuckets(6, new Date("2026-12-21T10:00:00+07:00"));
  assert.deepEqual(
    buckets.map((b) => b.key),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]
  );
  assert.deepEqual(
    buckets.map((b) => b.label),
    ["Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
  );
});

check("awal bulan dihitung 00:00 WIB (17:00 UTC hari sebelumnya)", () => {
  const buckets = monthBuckets(6, new Date("2026-12-21T10:00:00+07:00"));
  assert.equal(buckets[0].startIso, "2026-06-30T17:00:00.000Z");
  assert.equal(buckets[5].startIso, "2026-11-30T17:00:00.000Z");
});

check("dini hari tanggal 1 WIB tetap masuk bulan baru", () => {
  const buckets = monthBuckets(1, new Date("2026-12-01T00:30:00+07:00"));
  assert.equal(buckets[0].key, "2026-12");
});

check("pergantian tahun tidak salah bulan", () => {
  const buckets = monthBuckets(3, new Date("2026-01-15T05:00:00+07:00"));
  assert.deepEqual(
    buckets.map((b) => b.key),
    ["2025-11", "2025-12", "2026-01"]
  );
});

check("batas bulan memakai kalender Jakarta", () => {
  assert.equal(jakartaMonthKey("2026-11-30T16:59:59Z"), "2026-11");
  assert.equal(jakartaMonthKey("2026-11-30T17:00:00Z"), "2026-12");
  assert.equal(jakartaMonthKey(new Date("2026-12-31T23:59:00+07:00")), "2026-12");
  assert.equal(jakartaMonthKey(new Date("2027-01-01T00:00:00+07:00")), "2027-01");
});

check("jumlah bulan minimal satu", () => {
  const buckets = monthBuckets(0, new Date("2026-12-21T10:00:00+07:00"));
  assert.equal(buckets.length, 1);
  assert.equal(buckets[0].key, "2026-12");
});

check("angka ringkas untuk label batang", () => {
  assert.equal(compactAmount(0), "0");
  assert.equal(compactAmount(450), "450");
  assert.equal(compactAmount(600000), "600rb");
  assert.equal(compactAmount(1234567), "1,2jt");
  assert.equal(compactAmount(61300000), "61jt");
  assert.equal(compactAmount(1500000000), "1,5M");
});

console.log(`\nTREN LULUS — ${checks} pemeriksaan`);
