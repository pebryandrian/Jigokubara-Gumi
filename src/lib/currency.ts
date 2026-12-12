/**
 * Mata uang in-game Kotakita ditulis dengan awalan **$KK**, mis.
 * `$KK490.000`. Awalan ini dipakai di seluruh antarmuka — kartu brankas,
 * tabel, riwayat, dan pesan kesalahan — supaya tidak ada dua gaya
 * penulisan yang berbeda.
 */
export const CURRENCY_PREFIX = "$KK";

/** Angka rupiah gaya Indonesia tanpa awalan, mis. 490000 → "490.000". */
export function formatCurrencyAmount(value: number): string {
  if (!Number.isFinite(value)) return "0";

  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(Math.abs(value));
}

/** Harga lengkap dengan awalan, mis. 490000 → "$KK490.000". */
export function formatCurrency(value: number): string {
  const negative = value < 0;
  return `${negative ? "-" : ""}${CURRENCY_PREFIX}${formatCurrencyAmount(value)}`;
}
