"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  craftingRequestIdSchema,
  decideCraftingSchema,
  saveCraftingRecipeSchema,
  submitCraftingSchema,
} from "@/lib/validations";

export type CraftingActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("pengelola katalog")) {
    return "Kamu tidak memiliki izin mengubah resep crafting.";
  }
  if (normalized.includes("peninjau")) {
    return "Kamu tidak memiliki izin meninjau permintaan crafting.";
  }
  if (normalized.includes("sendiri")) {
    return "Permintaan milikmu sendiri tidak dapat diproses.";
  }
  if (normalized.includes("tidak mencukupi")) {
    return "Stok bahan tidak mencukupi. Kurangi jumlah craft atau pilih resep lain.";
  }
  if (normalized.includes("sudah diproses")) {
    return "Permintaan crafting ini sudah diproses. Muat ulang halaman.";
  }
  if (normalized.includes("alasan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("tidak aktif")) {
    return "Resep tersebut sedang tidak aktif.";
  }
  if (normalized.includes("pemilik")) {
    return "Hanya pemilik permintaan yang dapat membatalkannya.";
  }
  if (normalized.includes("bukti tidak valid")) {
    return "Bukti gambar tidak valid. Hapus lalu unggah ulang buktinya.";
  }
  if (normalized.includes("masih menunggu")) {
    return "Hanya permintaan yang masih menunggu dapat dibatalkan.";
  }
  if (normalized.includes("nama resep sudah")) {
    return "Nama resep sudah digunakan.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Data tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }
  if (
    normalized.includes("could not find the function") ||
    normalized.includes("does not exist")
  ) {
    return "Fitur crafting belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC crafting gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateCrafting() {
  revalidatePath("/crafting");
  revalidatePath("/persetujuan");
  revalidatePath("/brankas");
  revalidatePath("/kelola");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
}

export async function saveCraftingRecipeAction(input: {
  id?: string | null;
  name: string;
  description?: string;
  output_item_id: string;
  output_quantity: number;
  ingredients: { item_id: string; quantity: number }[];
  is_active?: boolean;
  sort_order?: number;
}): Promise<CraftingActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (
    !current.isOyabun &&
    !current.permissions.includes("catalog.manage")
  ) {
    return { error: "Kamu tidak memiliki izin mengubah resep crafting." };
  }

  const parsed = saveCraftingRecipeSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const uniqueItems = new Set(
    parsed.data.ingredients.map((row) => row.item_id)
  );
  if (uniqueItems.size !== parsed.data.ingredients.length) {
    return { error: "Bahan yang sama tidak boleh dipilih dua kali." };
  }
  if (uniqueItems.has(parsed.data.output_item_id)) {
    return {
      error: "Barang hasil tidak boleh menjadi bahan resepnya sendiri.",
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_crafting_recipe", {
    p_id: parsed.data.id ?? null,
    p_name: parsed.data.name,
    p_description: parsed.data.description ?? null,
    p_output_item_id: parsed.data.output_item_id,
    p_output_quantity: parsed.data.output_quantity,
    p_ingredients: parsed.data.ingredients,
    p_is_active: parsed.data.is_active,
    p_sort_order: parsed.data.sort_order,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateCrafting();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: parsed.data.id
      ? "Resep crafting diperbarui."
      : "Resep crafting ditambahkan.",
  };
}

export async function submitCraftingAction(input: {
  recipe_id: string;
  batches: number;
  actual_output: number;
  note?: string;
  proof_path?: string;
}): Promise<CraftingActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const limit = checkRateLimit(`crafting:submit:${current.user.id}`, {
    limit: 10,
    windowMs: 60_000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak permintaan crafting dalam waktu singkat. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const parsed = submitCraftingSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  let { data, error } = await supabase.rpc("submit_crafting", {
    p_recipe_id: parsed.data.recipe_id,
    p_batches: parsed.data.batches,
    p_note: parsed.data.note ?? null,
    p_actual_output: parsed.data.actual_output,
    p_proof_path: parsed.data.proof_path ?? null,
  });

  // Sebelum migrasi 0048 dijalankan, RPC belum mengenal p_proof_path.
  if (
    error &&
    /p_proof_path|could not find the function|schema cache/i.test(error.message)
  ) {
    const retry = await supabase.rpc("submit_crafting", {
      p_recipe_id: parsed.data.recipe_id,
      p_batches: parsed.data.batches,
      p_note: parsed.data.note ?? null,
      p_actual_output: parsed.data.actual_output,
    });
    data = retry.data;
    error = retry.error;
  }

  // Sebelum migrasi 0037 dijalankan, RPC masih memakai tiga argumen.
  // Laporan tetap tersimpan agar halaman tidak macet; hasil nyata baru
  // tercatat setelah migrasi dijalankan.
  if (error && /could not find the function/i.test(error.message)) {
    const legacy = await supabase.rpc("submit_crafting", {
      p_recipe_id: parsed.data.recipe_id,
      p_batches: parsed.data.batches,
      p_note: parsed.data.note ?? null,
    });

    if (legacy.error) return { error: mapRpcError(legacy.error.message) };

    revalidateCrafting();
    return {
      ok: true,
      id: typeof legacy.data === "string" ? legacy.data : undefined,
      message:
        "Laporan tersimpan, tetapi kolom hasil nyata belum aktif di database. Jalankan apply_all.sql.",
    };
  }

  if (error) return { error: mapRpcError(error.message) };

  revalidateCrafting();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message:
      "Laporan crafting dikirim. Bahan dicadangkan sampai Waka memverifikasi.",
  };
}

export async function decideCraftingAction(input: {
  request_id: string;
  approve: boolean;
  reason?: string;
}): Promise<CraftingActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (
    !current.isOyabun &&
    !current.permissions.includes("orders.review")
  ) {
    return { error: "Kamu tidak memiliki izin meninjau permintaan crafting." };
  }

  const parsed = decideCraftingSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  if (!parsed.data.approve && (parsed.data.reason ?? "").trim().length < 5) {
    return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_crafting", {
    p_request_id: parsed.data.request_id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateCrafting();
  return {
    ok: true,
    message: parsed.data.approve
      ? "Crafting disetujui. Bahan dipotong dari brankas dan hasil sudah masuk stok."
      : "Permintaan crafting ditolak dan cadangan bahan dilepas.",
  };
}

export async function cancelCraftingAction(input: {
  request_id: string;
}): Promise<CraftingActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const parsed = craftingRequestIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_crafting", {
    p_request_id: parsed.data.request_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateCrafting();
  return {
    ok: true,
    message: "Permintaan crafting dibatalkan dan cadangan bahan dilepas.",
  };
}
