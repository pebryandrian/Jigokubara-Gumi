/**
 * Perhitungan stok & uang yang murni (tanpa dependensi Next/Supabase),
 * sehingga bisa diuji langsung oleh Node.
 *
 * Sejak migrasi `0032` semua jumlah stok dalam **pcs**, sedangkan
 * `items.unit` hanya menentukan satuan harga dan `pack_size` menentukan
 * berapa pcs per satuan harga tersebut.
 */

export const STOCK_UNIT = "Pcs";

/** Label satuan stok untuk semua tampilan jumlah. */
export const STOCK_UNIT_LABEL = STOCK_UNIT;

/** Isi paket yang aman dipakai sebagai pembagi. */
export function safePackSize(packSize: number | null | undefined): number {
  const size = Number(packSize);
  return Number.isFinite(size) && size >= 1 ? Math.floor(size) : 1;
}

/**
 * Salinan aturan SQL `item_pack_size`: ambil angka awal bila
 * `pack_contents` berbentuk "100 Pcs".
 */
export function packSizeFromContents(contents: string | null | undefined): number {
  if (!contents) return 1;
  const match = contents.trim().match(/^(\d+)\s*pcs/i);
  if (!match) return 1;
  return safePackSize(Number(match[1]));
}

/**
 * Nilai uang proporsional:
 * `harga per satuan harga × jumlah pcs / isi paket`.
 * Contoh: Rp15.000/paket isi 100, 250 pcs → Rp37.500.
 */
export function proportionalAmount(
  price: number | null | undefined,
  quantity: number,
  packSize: number | null | undefined
): number | null {
  if (price === null || price === undefined) return null;
  if (!Number.isFinite(price) || !Number.isFinite(quantity)) return null;

  const size = safePackSize(packSize);
  return Math.round(((price * quantity) / size) * 100) / 100;
}

/** Jumlah paket setara; boleh pecahan, mis. 250 pcs / 100 = 2,5. */
export function packEquivalent(
  quantity: number,
  packSize: number | null | undefined
): number {
  const size = safePackSize(packSize);
  return Math.round((quantity / size) * 100) / 100;
}

/**
 * Berapa paket yang bisa diambil dari stok komponen:
 * `min(floor(stok_komponen / kebutuhan_per_paket))`.
 * Paket tanpa isi dianggap tidak tersedia.
 */
export function bundleAvailability(
  parts: { quantity: number; available_stock?: number | null }[]
): number {
  if (parts.length === 0) return 0;

  const possible = parts.map((part) =>
    part.quantity > 0
      ? Math.floor((part.available_stock ?? 0) / part.quantity)
      : 0
  );

  return Math.max(0, Math.min(...possible));
}
