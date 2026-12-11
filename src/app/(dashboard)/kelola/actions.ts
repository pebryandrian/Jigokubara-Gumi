"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import {
  categorySchema,
  itemSchema,
  stockMovementSchema,
} from "@/lib/validations";
import type { PermissionCode } from "@/types";

export type InventoryActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("pengelola katalog")) {
    return "Kamu tidak memiliki izin mengelola katalog.";
  }
  if (normalized.includes("pengelola inventaris")) {
    return "Kamu tidak memiliki izin mencatat pergerakan stok.";
  }
  if (normalized.includes("sudah digunakan") || normalized.includes("sudah ada")) {
    return "Nama tersebut sudah dipakai. Gunakan nama lain.";
  }
  if (normalized.includes("stok tidak mencukupi")) {
    return "Stok tidak mencukupi untuk pengurangan sebesar itu.";
  }
  if (normalized.includes("dicadangkan")) {
    return "Stok sedang dicadangkan untuk permintaan withdraw atau crafting. Selesaikan permintaan tersebut terlebih dahulu.";
  }
  if (normalized.includes("alasan")) {
    return "Koreksi stok wajib menyertakan alasan minimal 5 karakter.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Data tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("kategori tidak valid")) {
    return "Kategori yang dipilih tidak valid.";
  }

  console.error("RPC brankas gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

async function ensurePermission(
  code: PermissionCode
): Promise<InventoryActionResult | null> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes(code)) {
    return { error: "Kamu tidak memiliki izin untuk tindakan ini." };
  }

  return null;
}

function revalidateInventory() {
  revalidatePath("/brankas");
  revalidatePath("/kelola");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

export async function saveCategoryAction(input: {
  id?: string | null;
  name: string;
  description?: string;
  sort_order?: number;
  is_active?: boolean;
}): Promise<InventoryActionResult> {
  const denied = await ensurePermission("catalog.manage");
  if (denied) return denied;

  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_category", {
    p_id: parsed.data.id ?? null,
    p_name: parsed.data.name,
    p_description: parsed.data.description ?? null,
    p_sort_order: parsed.data.sort_order,
    p_is_active: parsed.data.is_active,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateInventory();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: parsed.data.id ? "Kategori diperbarui." : "Kategori ditambahkan.",
  };
}

export async function saveItemAction(input: {
  id?: string | null;
  category_id: string;
  name: string;
  subcategory?: string;
  unit: "pcs" | "paket" | "clip";
  pack_contents?: string;
  sell_price: number | string | null;
  sell_price_kotor: number | string | null;
  deposit_price: number | string | null;
  currency: "bersih" | "kotor";
  min_stock: number;
  description?: string;
  requires_deposit: boolean;
  is_sellable: boolean;
  is_active: boolean;
  sort_order: number;
}): Promise<InventoryActionResult> {
  const denied = await ensurePermission("catalog.manage");
  if (denied) return denied;

  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const data = parsed.data;
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("save_item", {
    p_id: data.id ?? null,
    p_category_id: data.category_id,
    p_name: data.name,
    p_subcategory: data.subcategory ?? null,
    p_unit: data.unit,
    p_pack_contents: data.pack_contents ?? null,
    p_sell_price: data.sell_price,
    p_sell_price_kotor: data.sell_price_kotor,
    p_deposit_price: data.deposit_price,
    p_currency: data.currency,
    p_min_stock: data.min_stock,
    p_description: data.description ?? null,
    p_requires_deposit: data.requires_deposit,
    p_is_active: data.is_active,
    p_sort_order: data.sort_order,
    p_is_sellable: data.is_sellable,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateInventory();
  return {
    ok: true,
    id: typeof id === "string" ? id : undefined,
    message: data.id ? "Barang diperbarui." : "Barang ditambahkan.",
  };
}

export async function recordStockMovementAction(input: {
  item_id: string;
  movement_type: "restock" | "koreksi";
  quantity: number;
  note?: string;
}): Promise<InventoryActionResult> {
  const denied = await ensurePermission("inventory.manage");
  if (denied) return denied;

  const parsed = stockMovementSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const data = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_stock_movement", {
    p_item_id: data.item_id,
    p_type: data.movement_type,
    p_quantity: data.quantity,
    p_note: data.note ?? null,
    p_reference_id: null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateInventory();
  return {
    ok: true,
    message:
      data.movement_type === "restock"
        ? "Stok berhasil ditambahkan."
        : "Koreksi stok tercatat.",
  };
}
