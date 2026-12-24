"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import { formatCurrency } from "@/lib/currency";
import { getSiteUrl } from "@/lib/env";
import {
  isDiscordNotificationConfigured,
  queueDiscordNotification,
} from "@/lib/discord";
import {
  notifyOrderDecision,
  notifyOrderPaymentSettled,
} from "@/lib/discord-events";
import { formatNumber } from "@/lib/utils";
import { ITEM_UNIT_LABELS, type CurrencyKind, type ItemUnit } from "@/types";
import {
  createOrderSchema,
  decideOrderSchema,
  orderIdSchema,
} from "@/lib/validations";

export type OrderActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("peninjau order")) {
    return "Kamu tidak memiliki izin meninjau order.";
  }
  if (normalized.includes("order sendiri")) {
    return "Kamu tidak dapat memproses order milikmu sendiri.";
  }
  if (normalized.includes("tidak mencukupi")) {
    return "Stok tidak mencukupi. Kurangi jumlah atau pilih barang lain.";
  }
  if (normalized.includes("dicadangkan")) {
    return "Stok sedang dicadangkan untuk permintaan withdraw atau crafting lain. Selesaikan permintaan tersebut terlebih dahulu.";
  }
  if (normalized.includes("sudah diproses")) {
    return "Order ini sudah diproses. Muat ulang halaman.";
  }
  if (normalized.includes("alasan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("tidak aktif")) {
    return "Barang tersebut sudah tidak dijual.";
  }
  if (normalized.includes("hanya untuk setoran")) {
    return "Barang ini hanya untuk deposit dan tidak dapat di-withdraw dari brankas.";
  }
  if (normalized.includes("harga uang")) {
    return "Harga barang untuk mata uang itu belum ditentukan. Pilih mata uang lain atau hubungi pengelola.";
  }
  if (normalized.includes("pemilik order")) {
    return "Hanya pemilik order yang dapat membatalkannya.";
  }
  if (normalized.includes("masih menunggu")) {
    return "Hanya order yang masih menunggu dapat dibatalkan.";
  }
  if (normalized.includes("pembayaran") || normalized.includes("lunas")) {
    return "Pembayaran hanya dapat ditandai lunas setelah withdraw disetujui.";
  }
  if (normalized.includes("disetujui")) {
    return "Hanya order yang sudah disetujui yang dapat diselesaikan.";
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
    return "Fitur withdraw belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC order gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateOrders() {
  revalidatePath("/order");
  revalidatePath("/persetujuan");
  revalidatePath("/ringkasan-keuangan");
  revalidatePath("/po");
  revalidatePath("/po/daftar");
  revalidatePath("/brankas");
  revalidatePath("/transactions");
  revalidatePath("/kelola");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

export async function createOrderAction(input: {
  items: {
    item_id: string;
    quantity: number;
    currency?: "bersih" | "kotor";
    preorder?: boolean;
  }[];
  note?: string;
  proof_path?: string;
  payment_status?: "lunas" | "hutang";
}): Promise<OrderActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const limit = checkRateLimit(`order:create:${current.user.id}`, {
    limit: 10,
    windowMs: 60_000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak order dalam waktu singkat. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_order", {
    p_items: parsed.data.items,
    p_note: parsed.data.note ?? null,
    p_proof_path: parsed.data.proof_path ?? null,
    p_payment_status: parsed.data.payment_status,
  });

  if (error) return { error: mapRpcError(error.message) };

  const hasPreorder = parsed.data.items.some((item) => item.preorder);
  const orderId = typeof data === "string" ? data : undefined;

  if (orderId && isDiscordNotificationConfigured()) {
    try {
      const { data: orderRow } = await supabase
        .from("orders")
        .select(
          "total_bersih, total_kotor, order_items(item_name, quantity, unit, currency_snapshot)"
        )
        .eq("id", orderId)
        .maybeSingle();

      const row = orderRow as {
        total_bersih: number | string | null;
        total_kotor: number | string | null;
        order_items:
          | {
              item_name: string;
              quantity: number;
              unit: ItemUnit;
              currency_snapshot: CurrencyKind;
            }[]
          | null;
      } | null;

      const lines = (row?.order_items ?? []).map(
        (item) =>
          `${item.item_name} × ${formatNumber(item.quantity)} ${
            ITEM_UNIT_LABELS[item.unit] ?? "Pcs"
          }`
      );

      const fields: { name: string; value: string }[] = [];
      const bersih = Number(row?.total_bersih ?? 0);
      const kotor = Number(row?.total_kotor ?? 0);
      if (bersih > 0) {
        fields.push({ name: "Uang Putih", value: formatCurrency(bersih) });
      }
      if (kotor > 0) {
        fields.push({ name: "Uang Merah", value: formatCurrency(kotor) });
      }
      fields.push({
        name: "Pembayaran",
        value: parsed.data.payment_status === "hutang" ? "Hutang" : "Lunas",
      });

      queueDiscordNotification({
        kind: "withdraw",
        preorder: hasPreorder,
        actor: {
          name: current.profile.ic_name || current.profile.username,
          username: current.profile.username,
          rank: current.profile.rank?.name ?? null,
        },
        lines,
        fields,
        note: parsed.data.note ?? null,
        url: `${getSiteUrl()}/persetujuan?tab=withdraw`,
      });
    } catch (notifyError) {
      console.error("Notifikasi Discord (withdraw) gagal disiapkan:", notifyError);
    }
  }

  revalidateOrders();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: hasPreorder
      ? "Permintaan preorder dikirim. Stok akan dipotong saat disetujui."
      : "Permintaan withdraw dikirim. Stok sudah dicadangkan untukmu.",
  };
}

export async function cancelOrderAction(input: {
  order_id: string;
}): Promise<OrderActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const parsed = orderIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_order", {
    p_order_id: parsed.data.order_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateOrders();
  return { ok: true, message: "Permintaan withdraw dibatalkan dan stok cadangan dilepas." };
}

async function ensureReviewer(): Promise<OrderActionResult | null> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes("orders.review")) {
    return { error: "Kamu tidak memiliki izin meninjau order." };
  }

  return null;
}

export async function decideOrderAction(input: {
  order_id: string;
  approve: boolean;
  reason?: string;
}): Promise<OrderActionResult> {
  const denied = await ensureReviewer();
  if (denied) return denied;

  const parsed = decideOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  if (!parsed.data.approve && (parsed.data.reason ?? "").trim().length < 5) {
    return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_order", {
    p_order_id: parsed.data.order_id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  let message = parsed.data.approve
    ? "Permintaan withdraw disetujui dan stok sudah dikurangi."
    : "Permintaan withdraw ditolak dan stok cadangan dilepas.";

  // Order lunas langsung menambah saldo brankas lewat trigger 0046.
  if (parsed.data.approve) {
    const { data: order } = await supabase
      .from("orders")
      .select("payment_status")
      .eq("id", parsed.data.order_id)
      .maybeSingle();

    if ((order as { payment_status?: string } | null)?.payment_status === "lunas") {
      message += " Pemasukan sudah dicatat ke brankas.";
    }
  }

  await notifyOrderDecision(
    parsed.data.order_id,
    parsed.data.approve,
    parsed.data.reason ?? null
  );

  revalidateOrders();
  return { ok: true, message };
}

export async function completeOrderAction(input: {
  order_id: string;
}): Promise<OrderActionResult> {
  const denied = await ensureReviewer();
  if (denied) return denied;

  const parsed = orderIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_order", {
    p_order_id: parsed.data.order_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateOrders();
  return { ok: true, message: "Withdraw ditandai selesai." };
}

export async function settleOrderPaymentAction(input: {
  order_id: string;
}): Promise<OrderActionResult> {
  const denied = await ensureReviewer();
  if (denied) return denied;

  const parsed = orderIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data: beforeData } = await supabase
    .from("orders")
    .select("payment_status")
    .eq("id", parsed.data.order_id)
    .maybeSingle();
  const wasUnpaid =
    (beforeData as { payment_status?: string } | null)?.payment_status ===
    "hutang";

  const { error } = await supabase.rpc("settle_order_payment", {
    p_order_id: parsed.data.order_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  // RPC idempoten: order yang sudah lunas tidak berubah lagi, jadi hanya
  // order yang benar-benar baru dilunasi yang dikabarkan ke Discord.
  if (wasUnpaid) {
    await notifyOrderPaymentSettled(parsed.data.order_id);
  }

  revalidateOrders();
  return {
    ok: true,
    message: "Pembayaran ditandai lunas. Pemasukan sudah masuk ke brankas.",
  };
}
