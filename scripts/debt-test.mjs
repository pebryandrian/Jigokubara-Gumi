// Uji perhitungan hutang withdraw tanpa database.
// Node 26 menjalankan berkas TypeScript langsung (type stripping).
import {
  computeDebtOffset,
  offsetTotals,
  orderDebtBreakdown,
  orderDebtValue,
  splitDebtTotals,
} from "../src/lib/debt.ts";
import { payrollDebtOffset, payrollNetAmount } from "../src/lib/payroll.ts";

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

check("hutang sebagian mengurangi sisa per mata uang", () => {
  const debt = orderDebtBreakdown({
    total_bersih: 400000,
    paid_bersih: 150000,
    total_kotor: 100000,
    paid_kotor: 40000,
  });
  if (debt.bersih !== 250000) throw new Error(`bersih ${debt.bersih}`);
  if (debt.kotor !== 60000) throw new Error(`kotor ${debt.kotor}`);
  if (debt.total !== 310000) throw new Error(`total ${debt.total}`);
});

check("hutang lunas tidak pernah negatif", () => {
  const value = orderDebtValue({
    total_bersih: 100000,
    paid_bersih: 150000,
    total_kotor: 50000,
    paid_kotor: 50000,
  });
  if (value !== 0) throw new Error(`hasil ${value}`);
});

check("splitDebtTotals memakai sisa hutang", () => {
  const totals = splitDebtTotals([
    { total_bersih: 400000, paid_bersih: 150000 },
    { total_kotor: 100000, paid_kotor: 25000 },
  ]);
  if (totals.bersih !== 250000) throw new Error(`bersih ${totals.bersih}`);
  if (totals.kotor !== 75000) throw new Error(`kotor ${totals.kotor}`);
  if (totals.total !== 325000) throw new Error(`total ${totals.total}`);
});

check("offsetTotals memisah mata uang dan bisa sebagian", () => {
  const offset = offsetTotals(
    { putih: 300000, kotor: 50000 },
    { putih: 400000, kotor: 80000 }
  );
  if (offset.putih !== 300000) throw new Error(`putih ${offset.putih}`);
  if (offset.kotor !== 50000) throw new Error(`kotor ${offset.kotor}`);
  if (offset.total !== 350000) throw new Error(`total ${offset.total}`);
});

check("offsetTotals tidak memotong lintas mata uang", () => {
  const offset = offsetTotals(
    { putih: 100000, kotor: 0 },
    { putih: 0, kotor: 100000 }
  );
  if (offset.total !== 0) throw new Error(JSON.stringify(offset));
});

check("computeDebtOffset melunasi order terlama lebih dulu", () => {
  const result = computeDebtOffset(
    { putih: 300000, kotor: 0 },
    [
      {
        id: "b",
        created_at: "2026-01-02T00:00:00Z",
        total_bersih: 200000,
      },
      {
        id: "a",
        created_at: "2026-01-01T00:00:00Z",
        total_bersih: 400000,
      },
    ]
  );
  if (result.putih !== 300000) throw new Error(`putih ${result.putih}`);
  if (result.orders.length !== 1) throw new Error("jumlah order");
  if (result.orders[0].order_id !== "a") throw new Error("urutan salah");
  if (result.orders[0].putih !== 300000) throw new Error("nominal salah");
});

check("computeDebtOffset melanjutkan ke order berikutnya", () => {
  const result = computeDebtOffset(
    { putih: 500000, kotor: 0 },
    [
      { id: "a", created_at: "2026-01-01T00:00:00Z", total_bersih: 400000 },
      { id: "b", created_at: "2026-01-02T00:00:00Z", total_bersih: 200000 },
    ]
  );
  if (result.putih !== 500000) throw new Error(`putih ${result.putih}`);
  if (result.orders.length !== 2) throw new Error("jumlah order");
  if (result.orders[0].putih !== 400000) throw new Error("order a");
  if (result.orders[1].putih !== 100000) throw new Error("order b");
});

check("computeDebtOffset memakai sisa hutang order", () => {
  const result = computeDebtOffset(
    { putih: 100000, kotor: 0 },
    [
      {
        id: "a",
        total_bersih: 400000,
        paid_bersih: 350000,
      },
    ]
  );
  if (result.putih !== 50000) throw new Error(`putih ${result.putih}`);
  if (result.orders[0].putih !== 50000) throw new Error("nominal");
});

check("payrollDebtOffset dan payrollNetAmount", () => {
  const payroll = {
    total_amount: 400000,
    debt_offset_putih: 250000,
    debt_offset_kotor: 50000,
  };
  if (payrollDebtOffset(payroll) !== 300000) throw new Error("offset");
  if (payrollNetAmount(payroll) !== 100000) throw new Error("net");
});

console.log(`\nHUTANG LULUS — ${checks} pemeriksaan`);
