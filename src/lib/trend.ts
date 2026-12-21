/**
 * Helper tren bulanan (zona WIB, UTC+7 tanpa DST).
 * Dipisah dari service agar bisa diuji tanpa database.
 */

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface MonthBucket {
  /** "YYYY-MM" menurut kalender Jakarta. */
  key: string;
  /** Label pendek bulan, mis. "Des". */
  label: string;
  /** Awal bulan (00:00 WIB) dalam ISO UTC — batas `gte` query. */
  startIso: string;
}

/** Kunci bulan "YYYY-MM" untuk sebuah waktu, menurut kalender Jakarta. */
export function jakartaMonthKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Daftar bulan terakhir (terlama → terbaru), termasuk bulan berjalan. */
export function monthBuckets(months: number, now = new Date()): MonthBucket[] {
  const count = Math.max(1, Math.floor(months));
  const shifted = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const monthIndex = shifted.getUTCMonth();

  const labelFormat = new Intl.DateTimeFormat("id-ID", {
    month: "short",
    timeZone: "UTC",
  });

  const buckets: MonthBucket[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const total = year * 12 + monthIndex - offset;
    const bucketYear = Math.floor(total / 12);
    const bucketMonth = total % 12;
    const key = `${bucketYear}-${String(bucketMonth + 1).padStart(2, "0")}`;
    const label = labelFormat
      .format(new Date(Date.UTC(bucketYear, bucketMonth, 1)))
      .replace(/\./g, "");
    const startIso = new Date(
      Date.UTC(bucketYear, bucketMonth, 1) - WIB_OFFSET_MS
    ).toISOString();

    buckets.push({ key, label, startIso });
  }

  return buckets;
}

/** Angka ringkas untuk label di atas batang: 1,2jt / 600rb / 45. */
export function compactAmount(value: number): string {
  const abs = Math.abs(value);
  if (!Number.isFinite(value)) return "0";

  if (abs >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toLocaleString("id-ID", {
      maximumFractionDigits: abs >= 10_000_000_000 ? 0 : 1,
    })}M`;
  }
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("id-ID", {
      maximumFractionDigits: abs >= 10_000_000 ? 0 : 1,
    })}jt`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toLocaleString("id-ID", {
      maximumFractionDigits: 0,
    })}rb`;
  }
  return value.toLocaleString("id-ID", { maximumFractionDigits: 0 });
}
