// Perhitungan hutang withdraw yang murni (tanpa database) agar mudah diuji.
//
// Satu order withdraw dapat memuat dua mata uang sekaligus: Uang Putih
// (`total_bersih`) dan Uang Merah (`total_kotor`). Hutang anggota adalah
// jumlah keduanya; mengabaikan salah satu membuat hutang Uang Merah tampak
// nol, padahal barangnya sudah diserahkan.

export interface DebtLike {
  total_bersih?: number | null;
  total_kotor?: number | null;
}

/** Nilai hutang satu order: Uang Putih ditambah Uang Merah. */
export function orderDebtValue(order: DebtLike): number {
  return (order.total_bersih ?? 0) + (order.total_kotor ?? 0);
}

export interface DebtTotals {
  /** Bagian Uang Putih. */
  bersih: number;
  /** Bagian Uang Merah. */
  kotor: number;
  /** Gabungan keduanya. */
  total: number;
}

/** Jumlahkan hutang beberapa order, dipisah per mata uang. */
export function splitDebtTotals(orders: readonly DebtLike[]): DebtTotals {
  let bersih = 0;
  let kotor = 0;

  for (const order of orders) {
    bersih += order.total_bersih ?? 0;
    kotor += order.total_kotor ?? 0;
  }

  return { bersih, kotor, total: bersih + kotor };
}
