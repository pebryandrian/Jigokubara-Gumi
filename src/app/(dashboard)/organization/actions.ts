"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import {
  approveMemberSchema,
  changeRankSchema,
  rejectMemberSchema,
  setStatusSchema,
} from "@/lib/validations";

export type MemberActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("hanya oyabun")) {
    return "Hanya Oyabun yang dapat melakukan tindakan ini.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Anggota tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("jabatan tidak valid")) {
    return "Jabatan yang dipilih tidak valid.";
  }
  if (normalized.includes("alasan penolakan")) {
    return "Alasan penolakan wajib diisi minimal 5 karakter.";
  }
  if (normalized.includes("akun sendiri") || normalized.includes("sendiri")) {
    return "Tidak dapat mengubah jabatan atau status akun sendiri.";
  }
  if (normalized.includes("status tidak valid")) {
    return "Status yang dipilih tidak valid.";
  }

  console.error("RPC anggota gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

async function ensureOyabun(): Promise<MemberActionResult | null> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun) {
    return { error: "Hanya Oyabun yang dapat melakukan tindakan ini." };
  }

  return null;
}

function revalidateOrganization() {
  revalidatePath("/organization");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
}

export async function approveMemberAction(input: {
  user_id: string;
  rank_id: string;
}): Promise<MemberActionResult> {
  const denied = await ensureOyabun();
  if (denied) return denied;

  const parsed = approveMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_member", {
    p_user_id: parsed.data.user_id,
    p_rank_id: parsed.data.rank_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateOrganization();
  return { ok: true, message: "Pendaftaran berhasil disetujui." };
}

export async function rejectMemberAction(input: {
  user_id: string;
  reason: string;
}): Promise<MemberActionResult> {
  const denied = await ensureOyabun();
  if (denied) return denied;

  const parsed = rejectMemberSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_member", {
    p_user_id: parsed.data.user_id,
    p_reason: parsed.data.reason,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateOrganization();
  return { ok: true, message: "Pendaftaran ditolak dan alasan disimpan." };
}

export async function changeMemberRankAction(input: {
  user_id: string;
  rank_id: string;
}): Promise<MemberActionResult> {
  const denied = await ensureOyabun();
  if (denied) return denied;

  const parsed = changeRankSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_member_rank", {
    p_user_id: parsed.data.user_id,
    p_rank_id: parsed.data.rank_id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateOrganization();
  return { ok: true, message: "Jabatan anggota berhasil diperbarui." };
}

export async function setMemberStatusAction(input: {
  user_id: string;
  status: "pending" | "active" | "rejected" | "suspended";
  reason?: string;
}): Promise<MemberActionResult> {
  const denied = await ensureOyabun();
  if (denied) return denied;

  const parsed = setStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();

  if (parsed.data.status === "rejected") {
    const reason = parsed.data.reason?.trim() ?? "";
    if (reason.length < 5) {
      return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
    }

    const { error } = await supabase.rpc("reject_member", {
      p_user_id: parsed.data.user_id,
      p_reason: reason,
    });

    if (error) return { error: mapRpcError(error.message) };
  } else {
    const { error } = await supabase.rpc("set_member_status", {
      p_user_id: parsed.data.user_id,
      p_status: parsed.data.status,
    });

    if (error) return { error: mapRpcError(error.message) };
  }

  revalidateOrganization();
  return { ok: true, message: "Status anggota berhasil diperbarui." };
}