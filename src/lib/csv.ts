/**
 * Pembentuk berkas CSV sederhana untuk ekspor data.
 *
 * Aturan yang dijaga:
 * - Pemisah kolom koma, baris CRLF, sesuai RFC 4180.
 * - Sel yang memuat koma, kutip, atau baris baru dibungkus kutip ganda.
 * - Nilai yang diawali karakter formula (=, +, @, tab, CR) diberi
 *   awalan apostrof agar tidak dieksekusi sebagai rumus saat dibuka
 *   di Excel/Sheets (CSV injection).
 * - Angka negatif seperti -1500 dibiarkan apa adanya supaya tetap
 *   terbaca sebagai angka, bukan teks.
 */

export type CsvValue = string | number | boolean | null | undefined;

export interface CsvColumn<T> {
  label: string;
  value: (row: T) => CsvValue;
}

const FORMULA_PREFIX = /^[=+@\t\r]/;
const NEGATIVE_TEXT = /^-(?![\d.,]*\d)/;

function escapeCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";

  let text = String(value);

  if (FORMULA_PREFIX.test(text) || NEGATIVE_TEXT.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

export function buildCsvRows(
  headers: string[],
  rows: CsvValue[][]
): string {
  const header = headers.map((label) => escapeCell(label)).join(",");
  const body = rows.map((row) =>
    row.map((value) => escapeCell(value)).join(",")
  );

  return [header, ...body].join("\r\n");
}

export function buildCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  return buildCsvRows(
    columns.map((column) => column.label),
    rows.map((row) => columns.map((column) => column.value(row)))
  );
}

/**
 * Bungkus CSV menjadi response unduhan. BOM UTF-8 disertakan agar
 * Excel membaca huruf beraksen dan tanda baca Indonesia dengan benar.
 */
export function csvResponse(filename: string, csv: string): Response {
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

/** Nama berkas aman: hanya huruf, angka, titik, dan tanda hubung. */
export function exportFilename(
  prefix: string,
  extension: "csv" | "xlsx" | "pdf",
  date = new Date()
): string {
  const stamp = date.toISOString().slice(0, 10);
  const safe = prefix.replace(/[^a-zA-Z0-9._-]/g, "-").replace(/-+/g, "-");
  return `${safe}-${stamp}.${extension}`;
}

export function csvFilename(prefix: string, date = new Date()): string {
  return exportFilename(prefix, "csv", date);
}
