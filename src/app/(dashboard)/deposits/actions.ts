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
  notifyDepositDecision,
  notifyPayrollPaid,
} from "@/lib/discord-events";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { formatNumber } from "@/lib/utils";
import {
  depositRuleSchema,
  payPayrollSchema,
  ruleIdSchema,
  settleDepositsSchema,
  submitDepositSchema,
  submitDepositsSchema,
  verifyDepositsSchema,
  verifyDepositSchema,
} from "@/lib/validations";
import type { PermissionCode } from "@/types";

export type DepositActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("izin")) {
    return "Kamu tidak memiliki izin untuk tindakan ini.";
  }
  if (normalized.includes("pembayaran setoran sendiri")) {
    return "Kamu tidak dapat menandai pembayaran setoran milikmu sendiri.";
  }
  if (normalized.includes("setoran sendiri")) {
    return "Kamu tidak dapat memverifikasi setoran milikmu sendiri.";
  }
  if (normalized.includes("setelah setoran diverifikasi")) {
    return "Pembayaran hanya dapat ditandai lunas setelah setoran diverifikasi.";
  }
  if (normalized.includes("sudah diproses")) {
    return "Setoran ini sudah diproses. Muat ulang halaman.";
  }
  if (normalized.includes("harga setor")) {
    return "Harga setor barang ini belum ditentukan. Hubungi pengelola.";
  }
  if (normalized.includes("wajib setor")) {
    return "Barang ini tidak termasuk daftar wajib setor.";
  }
  if (normalized.includes("dijual di kantor")) {
    return "Barang ini dijual di kantor dan tidak dapat di-deposit.";
  }
  if (normalized.includes("alasan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("tidak ada setoran")) {
    return "Tidak ada setoran terverifikasi yang belum dibayar.";
  }
  if (normalized.includes("pendapatan sendiri")) {
    return "Tidak dapat membayar pendapatan sendiri.";
  }
  if (normalized.includes("target setoran")) {
    return "Target setoran harus lebih dari nol.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Data tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("belum aktif") || normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }
  if (
    normalized.includes("could not find the function") ||
    normalized.includes("does not exist")
  ) {
    return "Fitur deposit belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC setoran gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateDeposits() {
  revalidatePath("/deposits");
  revalidatePath("/persetujuan");
  revalidatePath("/ringkasan-keuangan");
  revalidatePath("/ringkasan");
  revalidatePath("/payroll");
  revalidatePath("/transactions");
  revalidatePath("/treasury");
  revalidatePath("/brankas");
  revalidatePath("/kelola");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

async function ensurePermission(
  code: PermissionCode
): Promise<DepositActionResult | null> {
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

export async function saveDepositRuleAction(input: {
  item_id: string;
  target_quantity: number;
  period: "harian" | "mingguan";
  is_active?: boolean;
  note?: string;
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("deposits.rules");
  if (denied) return denied;

  const parsed = depositRuleSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_deposit_rule", {
    p_item_id: parsed.data.item_id,
    p_target_quantity: parsed.data.target_quantity,
    p_period: parsed.data.period,
    p_is_active: parsed.data.is_active,
    p_note: parsed.data.note ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateDeposits();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: "Aturan setoran disimpan.",
  };
}

export async function deleteDepositRuleAction(input: {
  rule_id: string;
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("deposits.rules");
  if (denied) return denied;

  const parsed = ruleIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_deposit_rule", {
    p_rule_id: parsed.data.rule_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateDeposits();
  return { ok: true, message: "Aturan setoran dihapus." };
}

export async function submitDepositAction(input: {
  item_id: string;
  quantity: number;
  note?: string;
  proof_path?: string;
  payment_status?: "lunas" | "hutang";
}): Promise<DepositActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const parsed = submitDepositSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  let { data, error } = await supabase.rpc("submit_deposit", {
    p_item_id: parsed.data.item_id,
    p_quantity: parsed.data.quantity,
    p_note: parsed.data.note ?? null,
    p_payment_status: parsed.data.payment_status,
    p_proof_path: parsed.data.proof_path ?? null,
  });

  // Database yang belum menjalankan migrasi 0047 belum mengenal p_proof_path.
  if (
    error &&
    /p_proof_path|could not find the function|schema cache/i.test(error.message)
  ) {
    const retry = await supabase.rpc("submit_deposit", {
      p_item_id: parsed.data.item_id,
      p_quantity: parsed.data.quantity,
      p_note: parsed.data.note ?? null,
      p_payment_status: parsed.data.payment_status,
    });
    data = retry.data;
    error = retry.error;
  }

  if (error) return { error: mapRpcError(error.message) };

  const depositId = typeof data === "string" ? data : undefined;

  if (depositId && isDiscordNotificationConfigured()) {
    try {
      const { data: depositRow } = await supabase
        .from("deposits")
        .select("quantity, value, payment_status, items(name)")
        .eq("id", depositId)
        .maybeSingle();

      const row = depositRow as {
        quantity: number;
        value: number | string;
        payment_status: string | null;
        items: { name: string } | { name: string }[] | null;
      } | null;

      const item = Array.isArray(row?.items) ? row?.items[0] : row?.items;
      const quantity = Number(row?.quantity ?? parsed.data.quantity);
      const value = Number(row?.value ?? 0);

      queueDiscordNotification({
        kind: "setoran",
        actor: {
          name: current.profile.ic_name || current.profile.username,
          username: current.profile.username,
          rank: current.profile.rank?.name ?? null,
        },
        lines: [
          `${item?.name ?? "Barang"} × ${formatNumber(quantity)} ${STOCK_UNIT_LABEL}`,
        ],
        fields: [
          { name: "Nilai", value: formatCurrency(value) },
          {
            name: "Pembayaran",
            value:
              (row?.payment_status ?? parsed.data.payment_status) === "hutang"
                ? "Hutang"
                : "Lunas",
          },
        ],
        note: parsed.data.note ?? null,
        url: `${getSiteUrl()}/persetujuan?tab=setoran`,
      });
    } catch (notifyError) {
      console.error("Notifikasi Discord (setoran) gagal disiapkan:", notifyError);
    }
  }

  revalidateDeposits();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message:
      parsed.data.payment_status === "lunas"
        ? "Terkirim dan menunggu verifikasi. Nilainya ditandai sudah dibayar."
        : "Terkirim dan menunggu verifikasi. Nilainya masuk antrean pendapatan.",
  };
}

export async function submitDepositsAction(input: {
  items: { item_id: string; quantity: number }[];
  note?: string;
  proof_path?: string;
  payment_status?: "lunas" | "hutang";
}): Promise<DepositActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const limit = checkRateLimit(`deposit:create:${current.user.id}`, {
    limit: 10,
    windowMs: 60_000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak deposit dalam waktu singkat. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const parsed = submitDepositsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_deposits", {
    p_items: parsed.data.items,
    p_note: parsed.data.note ?? null,
    p_proof_path: parsed.data.proof_path ?? null,
    p_payment_status: parsed.data.payment_status,
  });

  if (error) return { error: mapRpcError(error.message) };

  const batchId = typeof data === "string" ? data : undefined;

  if (batchId && isDiscordNotificationConfigured()) {
    try {
      const { data: depositRows } = await supabase
        .from("deposits")
        .select("quantity, value, payment_status, items(name)")
        .eq("batch_id", batchId);

      const rows = (depositRows ?? []) as {
        quantity: number;
        value: number | string;
        payment_status: string | null;
        items: { name: string } | { name: string }[] | null;
      }[];

      let total = 0;
      const lines = rows.map((row) => {
        const item = Array.isArray(row.items) ? row.items[0] : row.items;
        total += Number(row.value ?? 0);
        return `${item?.name ?? "Barang"} × ${formatNumber(Number(row.quantity ?? 0))} ${STOCK_UNIT_LABEL}`;
      });
      const paymentStatus =
        rows[0]?.payment_status ?? parsed.data.payment_status ?? "hutang";

      queueDiscordNotification({
        kind: "setoran",
        actor: {
          name: current.profile.ic_name || current.profile.username,
          username: current.profile.username,
          rank: current.profile.rank?.name ?? null,
        },
        lines,
        fields: [
          { name: "Nilai", value: formatCurrency(total) },
          {
            name: "Pembayaran",
            value: paymentStatus === "hutang" ? "Hutang" : "Lunas",
          },
        ],
        note: parsed.data.note ?? null,
        url: `${getSiteUrl()}/persetujuan?tab=setoran`,
      });
    } catch (notifyError) {
      console.error("Notifikasi Discord (setoran) gagal disiapkan:", notifyError);
    }
  }

  revalidateDeposits();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message:
      parsed.data.payment_status === "lunas"
        ? "Deposit dikirim dan menunggu verifikasi. Nilainya ditandai sudah dibayar."
        : "Deposit dikirim dan menunggu verifikasi. Nilainya masuk antrean pendapatan.",
  };
}

export async function settleDepositsAction(input: {
  deposit_ids: string[];
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("deposits.review");
  if (denied) return denied;

  const parsed = settleDepositsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("settle_deposit_payment", {
    p_deposit_ids: parsed.data.deposit_ids,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateDeposits();

  const count = typeof data === "number" ? data : 0;

  if (count === 0) {
    return { error: "Setoran ini sudah lunas. Muat ulang halaman." };
  }

  return {
    ok: true,
    message: `${count} setoran ditandai lunas. Saldo brankas otomatis berkurang.`,
  };
}

export async function verifyDepositAction(input: {
  deposit_id: string;
  approve: boolean;
  reason?: string;
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("deposits.review");
  if (denied) return denied;

  const parsed = verifyDepositSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  if (!parsed.data.approve && (parsed.data.reason ?? "").trim().length < 5) {
    return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("verify_deposit", {
    p_deposit_id: parsed.data.deposit_id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  await notifyDepositDecision(
    [parsed.data.deposit_id],
    parsed.data.approve,
    parsed.data.reason ?? null
  );

  revalidateDeposits();
  return {
    ok: true,
    message: parsed.data.approve
      ? "Setoran diverifikasi, stok dan pendapatan diperbarui. Bila sudah lunas, saldo brankas ikut berkurang."
      : "Setoran ditolak.",
  };
}

export async function verifyDepositsAction(input: {
  deposit_ids: string[];
  approve: boolean;
  reason?: string;
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("deposits.review");
  if (denied) return denied;

  const parsed = verifyDepositsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  if (!parsed.data.approve && (parsed.data.reason ?? "").trim().length < 5) {
    return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
  }

  const supabase = await createClient();
  const failed: string[] = [];
  const succeeded: string[] = [];
  let successCount = 0;

  for (const depositId of parsed.data.deposit_ids) {
    const { error } = await supabase.rpc("verify_deposit", {
      p_deposit_id: depositId,
      p_approve: parsed.data.approve,
      p_reason: parsed.data.reason ?? null,
    });

    if (error) {
      failed.push(mapRpcError(error.message));
    } else {
      successCount += 1;
      succeeded.push(depositId);
    }
  }

  revalidateDeposits();

  if (successCount === 0) {
    return { error: failed[0] ?? "Tindakan gagal diproses." };
  }

  await notifyDepositDecision(
    succeeded,
    parsed.data.approve,
    parsed.data.reason ?? null
  );

  if (failed.length > 0) {
    return {
      ok: true,
      message: `${successCount} setoran ${
        parsed.data.approve ? "diverifikasi" : "ditolak"
      }, ${failed.length} gagal: ${failed[0]}`,
    };
  }

  return {
    ok: true,
    message:
      parsed.data.deposit_ids.length > 1
        ? `${successCount} setoran ${
            parsed.data.approve ? "diverifikasi" : "ditolak"
          } sekaligus.${
            parsed.data.approve
              ? " Yang sudah lunas mengurangi saldo brankas."
              : ""
          }`
        : parsed.data.approve
          ? "Setoran diverifikasi, stok dan pendapatan diperbarui. Bila sudah lunas, saldo brankas ikut berkurang."
          : "Setoran ditolak.",
  };
}

export async function payPayrollAction(input: {
  user_id: string;
  note?: string;
  offset_debt?: boolean;
}): Promise<DepositActionResult> {
  const denied = await ensurePermission("payroll.pay");
  if (denied) return denied;

  const parsed = payPayrollSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  let result = await supabase.rpc("pay_payroll", {
    p_user_id: parsed.data.user_id,
    p_note: parsed.data.note ?? null,
    p_deposit_ids: null,
    p_offset_debt: parsed.data.offset_debt,
  });

  // Database yang belum menjalankan migrasi 0055 belum mengenal p_offset_debt.
  // Hanya dipakai bila pengguna memang tidak meminta potongan hutang.
  if (
    result.error &&
    parsed.data.offset_debt === false &&
    /p_offset_debt|could not find the function|schema cache|does not exist/i.test(
      result.error.message
    )
  ) {
    result = await supabase.rpc("pay_payroll", {
      p_user_id: parsed.data.user_id,
      p_note: parsed.data.note ?? null,
      p_deposit_ids: null,
    });
  }

  const { data, error } = result;
  if (error) return { error: mapRpcError(error.message) };

  const payrollId = typeof data === "string" ? data : undefined;
  let offsetTotal = 0;

  if (payrollId) {
    const { data: payrollData } = await supabase
      .from("payrolls")
      .select("debt_offset_putih, debt_offset_kotor")
      .eq("id", payrollId)
      .maybeSingle();

    if (payrollData) {
      const row = payrollData as {
        debt_offset_putih?: number | string | null;
        debt_offset_kotor?: number | string | null;
      };
      offsetTotal =
        Number(row.debt_offset_putih ?? 0) + Number(row.debt_offset_kotor ?? 0);
    }

    await notifyPayrollPaid(payrollId);
  }

  revalidateDeposits();
  return {
    ok: true,
    id: payrollId,
    message:
      offsetTotal > 0
        ? `Pendapatan dibayar. Potongan hutang ${formatCurrency(offsetTotal)} dicatat.`
        : "Pendapatan ditandai dibayar, setorannya terkunci, dan saldo brankas berkurang.",
  };
}
