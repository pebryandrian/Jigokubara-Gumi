import { ITEM_UNIT_LABELS, type ItemUnit } from "@/types";

export {
  STOCK_UNIT,
  STOCK_UNIT_LABEL,
  bundleAvailability,
  packEquivalent,
  packSizeFromContents,
  proportionalAmount,
  safePackSize,
} from "@/lib/stock-core";

/** Label satuan harga, mis. "paket" untuk barang Rp15.000/100 pcs. */
export function priceUnitLabel(unit: ItemUnit | null | undefined): string {
  return ITEM_UNIT_LABELS[unit ?? "pcs"];
}
