import "server-only";

import { countBusinessByStatus } from "@/services/business";
import { countCraftingByStatus } from "@/services/crafting";
import { countDepositsByStatus } from "@/services/deposits";
import { countOrdersByStatus } from "@/services/orders";

export interface PendingApprovalCounts {
  withdraw: number;
  setoran: number;
  crafting: number;
  bisnis: number;
  total: number;
}

/**
 * Jumlah antrean yang belum diverifikasi, dipakai untuk notifikasi menu
 * Persetujuan. Hanya kategori yang boleh ditinjau akun ini yang dihitung,
 * supaya angka di menu sama dengan isi halaman Persetujuan.
 */
export async function getPendingApprovalCounts(options: {
  canReviewOrders: boolean;
  canReviewDeposits: boolean;
}): Promise<PendingApprovalCounts> {
  const [withdraw, crafting, bisnis, setoran] = await Promise.all([
    options.canReviewOrders
      ? countOrdersByStatus("menunggu")
      : Promise.resolve(0),
    options.canReviewOrders
      ? countCraftingByStatus("menunggu")
      : Promise.resolve(0),
    options.canReviewOrders
      ? countBusinessByStatus("menunggu")
      : Promise.resolve(0),
    options.canReviewDeposits
      ? countDepositsByStatus("menunggu")
      : Promise.resolve(0),
  ]);

  return {
    withdraw,
    setoran,
    crafting,
    bisnis,
    total: withdraw + setoran + crafting + bisnis,
  };
}
