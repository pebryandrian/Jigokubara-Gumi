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
import { notifyBusinessDecision } from "@/lib/discord-events";
import { formatNumber } from "@/lib/utils";
import { ITEM_UNIT_LABELS, type ItemUnit } from "@/types";
import {
  businessDealIdSchema,
  decideBusinessDealSchema,
  submitBusinessDealSchema,
} from "@/lib/validations";

export type BusinessActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("menu bisnis")) {
    return "Menu Bisnis hanya untuk Paketan Jamur, Paketan Singkong, Paketan Borax, serta barang Prepare dan Attachment.";
  }
  if (normalized.includes("tidak punya stok sendiri")) {
    return "Paket tidak punya stok sendiri. Pilih barang komponennya.";
  }
  if (normalized.includes("mitra")) {
    return "Nama kelompok mitra harus 2–80 karakter.";
  }
  if (normalized.includes("saldo")) {
    return "Saldo brankas uang tidak mencukupi untuk transaksi ini.";
  }
  if (normalized.includes("uang")) {
    return "Bagian uang tidak lengkap: isi arah, jenis, dan nominal.";
  }
  if (normalized.includes("tidak mencukupi")) {
    return "Stok barang keluar tidak mencukupi. Kurangi jumlahnya atau tunggu stok masuk.";
  }
  if (normalized.includes("izin menyetujui")) {
    return "Kamu tidak memiliki izin menyetujui transaksi bisnis.";
  }
  if (normalized.includes("sendiri")) {
    return "Transaksi milikmu sendiri tidak dapat diproses.";
  }
  if (normalized.includes("sudah diproses")) {
    return "Transaksi ini sudah diproses. Muat ulang halaman.";
  }
  if (normalized.includes("alasan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("pembuat")) {
    return "Hanya pembuat transaksi yang dapat membatalkan.";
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
    return "Fitur Bisnis belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC bisnis gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateBusiness() {
  revalidatePath("/bisnis");
  revalidatePath("/persetujuan");
  revalidatePath("/brankas");
  revalidatePath("/kelola");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
}

export async function submitBusinessDealAction(input: {
  partner_name: string;
  out: { item_id: string; quantity: number }[];
  in: { item_id: string; quantity: number }[];
  note?: string;
  money_direction?: "keluar" | "masuk" | null;
  money_currency?: "putih" | "merah" | null;
  money_amount?: number | null;
}): Promise<BusinessActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const limit = checkRateLimit(`business:submit:${current.user.id}`, {
    limit: 10,
    windowMs: 60_000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak transaksi bisnis dalam waktu singkat. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const parsed = submitBusinessDealSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  // Barang yang sama tidak boleh muncul dua kali dalam satu arah.
  for (const lines of [parsed.data.out, parsed.data.in]) {
    const ids = lines.map((line) => line.item_id);
    if (new Set(ids).size !== ids.length) {
      return { error: "Satu barang hanya boleh muncul sekali per arah." };
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_business_deal", {
    p_partner_name: parsed.data.partner_name,
    p_out: parsed.data.out,
    p_in: parsed.data.in,
    p_note: parsed.data.note ?? null,
    p_money_direction: parsed.data.money_direction ?? null,
    p_money_currency: parsed.data.money_currency ?? null,
    p_money_amount: parsed.data.money_amount ?? null,
  });

  // Sebelum migrasi 0042 dijalankan, RPC masih memakai empat argumen.
  if (error && /could not find the function/i.test(error.message)) {
    if (parsed.data.money_amount) {
      return {
        error:
          "Uang pada transaksi bisnis belum aktif di database. Jalankan supabase/apply_all.sql, atau kirim tanpa uang.",
      };
    }

    const legacy = await supabase.rpc("submit_business_deal", {
      p_partner_name: parsed.data.partner_name,
      p_out: parsed.data.out,
      p_in: parsed.data.in,
      p_note: parsed.data.note ?? null,
    });

    if (legacy.error) return { error: mapRpcError(legacy.error.message) };

    revalidateBusiness();
    return {
      ok: true,
      id: typeof legacy.data === "string" ? legacy.data : undefined,
      message:
        "Transaksi bisnis dikirim tanpa uang karena kolom uang belum aktif di database.",
    };
  }

  if (error) return { error: mapRpcError(error.message) };

  const dealId = typeof data === "string" ? data : undefined;

  if (dealId && isDiscordNotificationConfigured()) {
    try {
      const { data: dealRow } = await supabase
        .from("business_deals")
        .select(
          "partner_name, money_direction, money_currency, money_amount, business_deal_items(item_name, direction, quantity, unit)"
        )
        .eq("id", dealId)
        .maybeSingle();

      const row = dealRow as {
        partner_name: string;
        money_direction: "keluar" | "masuk" | null;
        money_currency: "putih" | "merah" | null;
        money_amount: number | string | null;
        business_deal_items:
          | {
              item_name: string;
              direction: "keluar" | "masuk";
              quantity: number;
              unit: ItemUnit;
            }[]
          | null;
      } | null;

      const items = row?.business_deal_items ?? [];
      const side = (direction: "keluar" | "masuk") =>
        items
          .filter((item) => item.direction === direction)
          .map(
            (item) =>
              `${item.item_name} × ${formatNumber(item.quantity)} ${
                ITEM_UNIT_LABELS[item.unit] ?? "Pcs"
              }`
          );

      const outLines = side("keluar");
      const inLines = side("masuk");
      const lines: string[] = [];
      if (outLines.length > 0) lines.push(`Keluar: ${outLines.join(", ")}`);
      if (inLines.length > 0) lines.push(`Masuk: ${inLines.join(", ")}`);
      if (lines.length === 0) lines.push("Tanpa barang (hanya uang)");

      const fields: { name: string; value: string }[] = [
        { name: "Mitra", value: row?.partner_name ?? parsed.data.partner_name },
      ];

      const moneyAmount = Number(row?.money_amount ?? 0);
      if (moneyAmount > 0 && row?.money_direction && row?.money_currency) {
        const currencyLabel =
          row.money_currency === "merah" ? "Uang Merah" : "Uang Putih";
        fields.push({
          name: "Uang",
          value: `${row.money_direction === "keluar" ? "Keluar" : "Masuk"} · ${currencyLabel} ${formatCurrency(moneyAmount)}`,
        });
      }

      queueDiscordNotification({
        kind: "bisnis",
        actor: {
          name: current.profile.ic_name || current.profile.username,
          username: current.profile.username,
          rank: current.profile.rank?.name ?? null,
        },
        lines,
        fields,
        note: parsed.data.note ?? null,
        url: `${getSiteUrl()}/persetujuan?tab=bisnis`,
      });
    } catch (notifyError) {
      console.error("Notifikasi Discord (bisnis) gagal disiapkan:", notifyError);
    }
  }

  revalidateBusiness();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: "Transaksi bisnis dikirim. Barang keluar dicadangkan sampai Waka memverifikasi.",
  };
}

export async function decideBusinessDealAction(input: {
  deal_id: string;
  approve: boolean;
  reason?: string;
}): Promise<BusinessActionResult> {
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
    return { error: "Kamu tidak memiliki izin meninjau transaksi bisnis." };
  }

  const parsed = decideBusinessDealSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_business_deal", {
    p_deal_id: parsed.data.deal_id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  await notifyBusinessDecision(
    parsed.data.deal_id,
    parsed.data.approve,
    parsed.data.reason ?? null
  );

  revalidateBusiness();
  return {
    ok: true,
    message: parsed.data.approve
      ? "Transaksi bisnis disetujui. Stok sudah disesuaikan."
      : "Transaksi bisnis ditolak.",
  };
}

export async function cancelBusinessDealAction(input: {
  deal_id: string;
}): Promise<BusinessActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const parsed = businessDealIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_business_deal", {
    p_deal_id: parsed.data.deal_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateBusiness();
  return { ok: true, message: "Transaksi bisnis dibatalkan." };
}
