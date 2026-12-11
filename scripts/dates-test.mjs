// Uji helper tanggal tanpa database.
// Node 26 menjalankan berkas TypeScript langsung (type stripping),
// jadi helper produksi di src/lib/dates.ts diuji apa adanya.
import assert from "node:assert/strict";
import {
  endOfDayWib,
  parseDateParam,
  startOfDayWib,
} from "../src/lib/dates.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("tanggal ISO diterima apa adanya", () => {
  assert.equal(parseDateParam("2026-12-11"), "2026-12-11");
  assert.equal(parseDateParam("2026-01-02"), "2026-01-02");
});

check("spasi di tepi dibuang", () => {
  assert.equal(parseDateParam("  2026-12-11 "), "2026-12-11");
});

check("nilai kosong menjadi undefined", () => {
  assert.equal(parseDateParam(undefined), undefined);
  assert.equal(parseDateParam(null), undefined);
  assert.equal(parseDateParam(""), undefined);
  assert.equal(parseDateParam("   "), undefined);
});

check("format asing ditolak", () => {
  for (const value of [
    "11-12-2026",
    "2026/12/11",
    "2026-12",
    "20261211",
    "2026-13-01x",
    "kemarin",
    "2026-12-11T00:00:00Z",
  ]) {
    assert.equal(parseDateParam(value), undefined, value);
  }
});

check("awal hari memakai offset WIB", () => {
  assert.equal(startOfDayWib("2026-12-11"), "2026-12-11T00:00:00+07:00");
});

check("akhir hari mencakup seluruh detik terakhir", () => {
  assert.equal(endOfDayWib("2026-12-11"), "2026-12-11T23:59:59.999+07:00");
});

check("rentang WIB setara UTC yang benar", () => {
  // 11 Des 00:00 WIB = 10 Des 17:00 UTC.
  const start = new Date(startOfDayWib("2026-12-11"));
  assert.equal(start.toISOString(), "2026-12-10T17:00:00.000Z");

  // 11 Des 23:59:59.999 WIB = 11 Des 16:59:59.999 UTC.
  const end = new Date(endOfDayWib("2026-12-11"));
  assert.equal(end.toISOString(), "2026-12-11T16:59:59.999Z");
});

console.log(`\nTANGGAL LULUS — ${checks} pemeriksaan`);
