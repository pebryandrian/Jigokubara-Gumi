// Perhitungan hutang withdraw yang murni (tanpa database) agar mudah diuji.
//
// Satu order withdraw dapat memuat dua mata uang sekaligus: Uang Putih
// (`total_bersih`) dan Uang Merah (`total_kotor`). Hutang anggota adalah
// sisa keduanya setelah dikurangi pembayaran sebagian (`paid_bersih`,
// `paid_kotor`). Mengabaikan salah satu membuat hutang Uang Merah tampak
// nol, padahal barangnya sudah diserahkan.

export interface DebtLike {
  total_bersih?: number | null;
  total_kotor?: number | null;
  paid_bersih?: number | null;
  paid_kotor?: number | null;
}

export interface DebtBreakdown {
  /** Sisa hutang Uang Putih. */
  bersih: number;
  /** Sisa hutang Uang Merah. */
  kotor: number;
  /** Gabungan sisa keduanya. */
  total: number;
}

function amount(value: number | null | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Sisa hutang satu order per mata uang (tidak pernah negatif). */
export function orderDebtBreakdown(order: DebtLike): DebtBreakdown {
  const bersih = Math.max(amount(order.total_bersih) - amount(order.paid_bersih), 0);
  const kotor = Math.max(amount(order.total_kotor) - amount(order.paid_kotor), 0);

  return { bersih, kotor, total: bersih + kotor };
}

/** Nilai sisa hutang satu order: Uang Putih ditambah Uang Merah. */
export function orderDebtValue(order: DebtLike): number {
  return orderDebtBreakdown(order).total;
}

export interface DebtTotals {
  /** Bagian Uang Putih. */
  bersih: number;
  /** Bagian Uang Merah. */
  kotor: number;
  /** Gabungan keduanya. */
  total: number;
}

/** Jumlahkan sisa hutang beberapa order, dipisah per mata uang. */
export function splitDebtTotals(orders: readonly DebtLike[]): DebtTotals {
  let bersih = 0;
  let kotor = 0;

  for (const order of orders) {
    const debt = orderDebtBreakdown(order);
    bersih += debt.bersih;
    kotor += debt.kotor;
  }

  return { bersih, kotor, total: bersih + kotor };
}

export interface CurrencyAmounts {
  putih?: number | null;
  kotor?: number | null;
}

export interface OffsetTotal {
  putih: number;
  kotor: number;
  total: number;
}

/** Perkiraan potongan dari total pendapatan dan total hutang per mata uang. */
export function offsetTotals(
  earnings: CurrencyAmounts,
  debt: CurrencyAmounts
): OffsetTotal {
  const putih = Math.min(
    Math.max(amount(earnings.putih), 0),
    Math.max(amount(debt.putih), 0)
  );
  const kotor = Math.min(
    Math.max(amount(earnings.kotor), 0),
    Math.max(amount(debt.kotor), 0)
  );

  return { putih, kotor, total: putih + kotor };
}

export interface OffsetOrderLike extends DebtLike {
  id?: string;
  created_at?: string | null;
}

export interface DebtOffsetEntry {
  order_id: string;
  putih: number;
  kotor: number;
}

export interface DebtOffsetResult extends OffsetTotal {
  orders: DebtOffsetEntry[];
}

/**
 * Hitung potongan hutang dari pendapatan per mata uang.
 *
 * Aturan yang sama dengan RPC `pay_payroll`: hutang putih hanya dipotong
 * dari pendapatan putih, hutang merah dari pendapatan merah; order terlama
 * dilunasi lebih dulu; sisanya boleh dipotong sebagian.
 */
export function computeDebtOffset(
  earnings: CurrencyAmounts,
  orders: readonly OffsetOrderLike[]
): DebtOffsetResult {
  let availablePutih = Math.max(amount(earnings.putih), 0);
  let availableKotor = Math.max(amount(earnings.kotor), 0);
  const startPutih = availablePutih;
  const startKotor = availableKotor;
  const entries: DebtOffsetEntry[] = [];

  const ordered = [...orders].sort((left, right) => {
    const leftTime = left.created_at ? Date.parse(left.created_at) : 0;
    const rightTime = right.created_at ? Date.parse(right.created_at) : 0;
    const safeLeft = Number.isFinite(leftTime) ? leftTime : 0;
    const safeRight = Number.isFinite(rightTime) ? rightTime : 0;

    if (safeLeft !== safeRight) return safeLeft - safeRight;
    return String(left.id ?? "").localeCompare(String(right.id ?? ""));
  });

  for (const order of ordered) {
    if (availablePutih <= 0 && availableKotor <= 0) break;

    const debt = orderDebtBreakdown(order);
    const putih = Math.min(debt.bersih, availablePutih);
    const kotor = Math.min(debt.kotor, availableKotor);

    if (putih > 0 || kotor > 0) {
      entries.push({
        order_id: order.id ?? "",
        putih,
        kotor,
      });
      availablePutih -= putih;
      availableKotor -= kotor;
    }
  }

  return {
    putih: startPutih - availablePutih,
    kotor: startKotor - availableKotor,
    total: startPutih - availablePutih + (startKotor - availableKotor),
    orders: entries,
  };
}
