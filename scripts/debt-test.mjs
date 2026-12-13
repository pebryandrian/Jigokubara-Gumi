// Uji perhitungan hutang withdraw tanpa database.
// Node 26 menjalankan berkas TypeScript langsung (type stripping).
import { orderDebtValue, splitDebtTotals } from "../src/lib/debt.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("hutang Uang Putih saja", () => {
  const value = orderDebtValue({ total_bersih: 250000, total_kotor: 0 });
  if (value !== 250000) throw new Error(`hasil ${value}`);
});

check("hutang Uang Merah saja tidak lagi nol", () => {
  const value = orderDebtValue({ total_bersih: 0, total_kotor: 360000 });
  if (value !== 360000) throw new Error(`hasil ${value}`);
});

check("hutang campuran dijumlahkan", () => {
  const value = orderDebtValue({ total_bersih: 120000, total_kotor: 80000 });
  if (value !== 200000) throw new Error(`hasil ${value}`);
});

check("nilai kosong dianggap nol", () => {
  const value = orderDebtValue({ total_bersih: null, total_kotor: null });
  if (value !== 0) throw new Error(`hasil ${value}`);
});

check("kolom yang tidak ada dianggap nol", () => {
  const value = orderDebtValue({});
  if (value !== 0) throw new Error(`hasil ${value}`);
});

check("total dipisah per mata uang", () => {
  const totals = splitDebtTotals([
    { total_bersih: 100000, total_kotor: 0 },
    { total_bersih: 0, total_kotor: 360000 },
    { total_bersih: 50000, total_kotor: 25000 },
  ]);
  if (totals.bersih !== 150000) throw new Error(`bersih ${totals.bersih}`);
  if (totals.kotor !== 385000) throw new Error(`kotor ${totals.kotor}`);
  if (totals.total !== 535000) throw new Error(`total ${totals.total}`);
});

check("daftar kosong menghasilkan nol", () => {
  const totals = splitDebtTotals([]);
  if (totals.bersih !== 0 || totals.kotor !== 0 || totals.total !== 0) {
    throw new Error(JSON.stringify(totals));
  }
});

console.log(`\nHUTANG LULUS — ${checks} pemeriksaan`);
