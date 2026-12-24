"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/env";
import {
  approveMemberSchema,
  changeRankSchema,
  rejectMemberSchema,
  resetLinkSchema,
  setStatusSchema,
} from "@/lib/validations";

export type MemberActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Hanya untuk createPasswordResetLinkAction. */
  url?: string;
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

/**
 * Oyabun membuat tautan atur ulang kata sandi untuk anggota (pengganti email
 * pemulihan yang tidak selalu sampai). Tautan memakai token sekali pakai dari
 * Supabase Auth; ditampilkan sekali ke Oyabun untuk disalin lalu dikirim
 * manual ke anggota. Tautan/token tidak disimpan di database maupun log.
 */
export async function createPasswordResetLinkAction(input: {
  user_id: string;
}): Promise<MemberActionResult> {
  const denied = await ensureOyabun();
  if (denied) return denied;

  const current = await getCurrentUserWithPermissions();
  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const parsed = resetLinkSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }
  if (parsed.data.user_id === current.user.id) {
    return {
      error: "Gunakan halaman Profil Saya untuk mengganti kata sandi sendiri.",
    };
  }

  const limit = checkRateLimit(`reset-link:${current.user.id}`, {
    limit: 5,
    windowMs: 10 * 60 * 1000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak tautan reset dibuat. Coba lagi dalam ${Math.max(
        1,
        Math.ceil(limit.retryAfterSeconds / 60)
      )} menit.`,
    };
  }

  try {
    const admin = createAdminClient();

    const { data: profileData } = await admin
      .from("profiles")
      .select("id, ic_name, username, status")
      .eq("id", parsed.data.user_id)
      .maybeSingle();

    const target = profileData as {
      id: string;
      ic_name: string;
      username: string;
      status: string;
    } | null;

    if (!target) {
      return { error: "Anggota tidak ditemukan. Muat ulang halaman." };
    }
    if (target.status !== "active") {
      return { error: "Tautan reset hanya dapat dibuat untuk anggota aktif." };
    }

    const { data: authData, error: userError } =
      await admin.auth.admin.getUserById(target.id);

    const email = authData.user?.email ?? "";
    if (userError || !email) {
      console.error("getUserById gagal:", userError?.message);
      return { error: "Email akun anggota tidak ditemukan di Supabase Auth." };
    }

    const { data: linkData, error: linkError } =
      await admin.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo: `${getSiteUrl()}/atur-ulang-sandi` },
      });

    const link = linkData?.properties?.action_link;
    if (linkError || !link) {
      console.error("generateLink recovery gagal:", linkError?.message);
      const normalized = (linkError?.message ?? "").toLowerCase();
      if (normalized.includes("rate limit") || normalized.includes("too many")) {
        return {
          error: "Supabase membatasi pembuatan tautan. Coba lagi beberapa saat lagi.",
        };
      }
      return { error: "Tautan reset gagal dibuat. Coba lagi." };
    }

    // Audit tanpa tautan/token.
    try {
      await admin.from("activity_logs").insert({
        actor_id: current.user.id,
        action: "member.reset_link",
        entity: "profiles",
        entity_id: target.id,
        after: { username: target.username },
      });
    } catch (auditError) {
      console.error("Audit tautan reset gagal dicatat:", auditError);
    }

    revalidateOrganization();
    return {
      ok: true,
      url: link,
      message: "Tautan reset sandi dibuat. Salin dan kirim ke anggota.",
    };
  } catch (error) {
    console.error("Tautan reset sandi gagal dibuat:", error);
    return { error: "Tautan reset gagal dibuat. Periksa konfigurasi server." };
  }
}