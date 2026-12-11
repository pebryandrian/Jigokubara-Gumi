/**
 * Bantuan rentang tanggal untuk filter.
 *
 * Database menyimpan waktu sebagai `timestamptz` (UTC), sedangkan pengguna
 * membaca tanggal menurut jam organisasi (WIB, +07:00). Semua batas hari
 * dikonversi ke offset +07:00 agar "11 Desember" berarti 11 Desember WIB,
 * bukan 11 Desember UTC (yang setara 07:00 WIB).
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Tanggal ISO `YYYY-MM-DD` dari query string; nilai lain diabaikan. */
export function parseDateParam(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return ISO_DATE.test(trimmed) ? trimmed : undefined;
}

/** Awal hari WIB dalam bentuk yang diterima PostgREST. */
export function startOfDayWib(date: string): string {
  return `${date}T00:00:00+07:00`;
}

/** Akhir hari WIB (inklusif) dalam bentuk yang diterima PostgREST. */
export function endOfDayWib(date: string): string {
  return `${date}T23:59:59.999+07:00`;
}
