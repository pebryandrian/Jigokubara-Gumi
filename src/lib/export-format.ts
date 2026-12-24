import type { CsvValue } from "./csv";

export const EXPORT_FORMATS = ["csv", "xlsx", "pdf"] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: "CSV",
  xlsx: "Excel",
  pdf: "PDF",
};

export function isExportFormat(value: string): value is ExportFormat {
  return (EXPORT_FORMATS as readonly string[]).includes(value);
}

/**
 * Bentuk netral data ekspor: dipakai bersama oleh pembentuk CSV, Excel, dan
 * PDF. Nilai tetap mentah (angka sebagai number) supaya Excel bisa menghitung
 * dan CSV tidak berubah menjadi teks berformat.
 */
export interface ExportTable {
  /** Awalan nama berkas, mis. "stok-brankas". */
  baseName: string;
  /** Judul dokumen untuk PDF. */
  title: string;
  /** Nama lembar untuk Excel. */
  sheetName: string;
  headers: string[];
  rows: CsvValue[][];
}
