"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import {
  decideWithdrawalSchema,
  transactionIdSchema,
  treasuryTransactionSchema,
  withdrawalSchema,
} from "@/lib/validations";

export type TreasuryActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("tidak memiliki izin")) {
    return "Kamu tidak memiliki izin mencatat transaksi keuangan.";
  }
  if (normalized.includes("hanya oyabun")) {
    return "Hanya Oyabun yang dapat menyetujui atau menolak penarikan.";
  }
  if (normalized.includes("tidak mencukupi")) {
    return "Saldo tidak mencukupi untuk transaksi ini.";
  }
  if (normalized.includes("sudah diputuskan")) {
    return "Pengajuan ini sudah diputuskan. Muat ulang halaman.";
  }
  if (normalized.includes("bukan pengajuan penarikan")) {
    return "Transaksi ini bukan pengajuan penarikan.";
  }
  if (normalized.includes("masih menunggu")) {
    return "Hanya pengajuan yang masih menunggu dapat dibatalkan.";
  }
  if (normalized.includes("alasan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("nominal")) {
    return "Nominal harus lebih dari nol.";
  }
  if (normalized.includes("keterangan") || normalized.includes("keperluan")) {
    return "Keterangan wajib diisi minimal 3 karakter.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Data tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }

  console.error("RPC treasury gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateTreasury() {
  revalidatePath("/treasury");
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

export async function recordTransactionAction(input: {
  account_id: string;
  type: "masuk" | "keluar" | "setoran";
  amount: number;
  description: string;
  reference?: string;
}): Promise<TreasuryActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes("treasury.write")) {
    return { error: "Kamu tidak memiliki izin mencatat transaksi keuangan." };
  }

  const parsed = treasuryTransactionSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_treasury_transaction", {
    p_account_id: parsed.data.account_id,
    p_type: parsed.data.type,
    p_amount: parsed.data.amount,
    p_description: parsed.data.description,
    p_reference: parsed.data.reference ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateTreasury();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: "Transaksi tercatat dan saldo diperbarui.",
  };
}

export async function requestWithdrawalAction(input: {
  account_id: string;
  amount: number;
  description: string;
}): Promise<TreasuryActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const parsed = withdrawalSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_withdrawal", {
    p_account_id: parsed.data.account_id,
    p_amount: parsed.data.amount,
    p_description: parsed.data.description,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateTreasury();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: "Pengajuan penarikan dikirim dan menunggu persetujuan Oyabun.",
  };
}

export async function decideWithdrawalAction(input: {
  transaction_id: string;
  approve: boolean;
  reason?: string;
}): Promise<TreasuryActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (!current.isOyabun) {
    return { error: "Hanya Oyabun yang dapat menyetujui atau menolak penarikan." };
  }

  const parsed = decideWithdrawalSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  if (!parsed.data.approve && (parsed.data.reason ?? "").trim().length < 5) {
    return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_withdrawal", {
    p_transaction_id: parsed.data.transaction_id,
    p_approve: parsed.data.approve,
    p_reason: parsed.data.reason ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateTreasury();
  return {
    ok: true,
    message: parsed.data.approve
      ? "Penarikan disetujui dan saldo sudah dikurangi."
      : "Penarikan ditolak; saldo tidak berubah.",
  };
}

export async function cancelWithdrawalAction(input: {
  transaction_id: string;
}): Promise<TreasuryActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const parsed = transactionIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_withdrawal", {
    p_transaction_id: parsed.data.transaction_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateTreasury();
  return { ok: true, message: "Pengajuan penarikan dibatalkan." };
}
