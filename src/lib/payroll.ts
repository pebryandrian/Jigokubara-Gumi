// Perhitungan nominal payroll yang murni (tanpa database).
//
// `total_amount` adalah nilai bruto pendapatan (nilai setoran yang dibayar).
// Potongan hutang withdraw dicatat terpisah, sehingga uang tunai yang
// dibayarkan adalah bruto dikurangi potongan.

export interface PayrollAmounts {
  total_amount?: number | null;
  debt_offset_putih?: number | null;
  debt_offset_kotor?: number | null;
}

function amount(value: number | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Total potongan hutang (putih + merah) pada satu payroll. */
export function payrollDebtOffset(payroll: PayrollAmounts): number {
  return Math.max(amount(payroll.debt_offset_putih), 0) +
    Math.max(amount(payroll.debt_offset_kotor), 0);
}

/** Uang tunai yang dibayarkan ke anggota setelah potongan hutang. */
export function payrollNetAmount(payroll: PayrollAmounts): number {
  return Math.max(amount(payroll.total_amount) - payrollDebtOffset(payroll), 0);
}
