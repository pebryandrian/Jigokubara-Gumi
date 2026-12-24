"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  changePasswordSchema,
  confirmMfaEnrollmentSchema,
  disableMfaSchema,
} from "@/lib/validations";

export type ProfileActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

export type MfaActionResult = ProfileActionResult & {
  factorId?: string;
  qrCode?: string;
  secret?: string;
};

function mapMfaActionError(message: string): string {
  const normalized = message.toLowerCase();

  if (normalized.includes("rate") || normalized.includes("too many")) {
    return "Terlalu banyak percobaan. Coba lagi beberapa saat.";
  }
  if (normalized.includes("expired")) {
    return "Kode verifikasi sudah kedaluwarsa. Masukkan kode terbaru.";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("code") ||
    normalized.includes("totp")
  ) {
    return "Kode verifikasi salah. Periksa 6 digit terbaru di aplikasi autentikator.";
  }
  if (
    normalized.includes("fetch") ||
    normalized.includes("network") ||
    normalized.includes("timeout") ||
    normalized.includes("etimedout") ||
    normalized.includes("econnreset") ||
    normalized.includes("failed to fetch")
  ) {
    return "Tidak dapat menghubungi server. Periksa koneksi internet lalu coba lagi.";
  }

  return "Verifikasi gagal. Coba lagi.";
}

async function logMfaAudit(
  actorId: string,
  action: "member.mfa_enabled" | "member.mfa_disabled"
): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("activity_logs").insert({
      actor_id: actorId,
      action,
      entity: "profiles",
      entity_id: actorId,
      after: { factor_type: "totp" },
    });
    if (error) {
      console.error("Audit 2FA gagal dicatat:", error.message);
    }
  } catch (auditError) {
    console.error("Audit 2FA gagal dicatat:", auditError);
  }
}

export async function changeMyPasswordAction(input: {
  current_password: string;
  password: string;
  confirm_password: string;
}): Promise<ProfileActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const email = current.user.email;
  if (!email) {
    return {
      error:
        "Akun ini tidak memiliki email. Gunakan halaman Lupa Kata Sandi untuk mengatur ulang.",
    };
  }

  const limit = checkRateLimit(`profile:password:${current.user.id}`, {
    limit: 5,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient();

  // Pastikan pemilik sesi tahu kata sandi saat ini sebelum menggantinya.
  const verify = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.current_password,
  });
  if (verify.error) {
    return { error: "Kata sandi saat ini salah." };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    const normalized = error.message.toLowerCase();
    if (
      normalized.includes("should be different") ||
      normalized.includes("same as")
    ) {
      return {
        error: "Kata sandi baru harus berbeda dari kata sandi saat ini.",
      };
    }
    if (normalized.includes("rate") || normalized.includes("too many")) {
      return { error: "Terlalu banyak percobaan. Coba lagi beberapa saat." };
    }
    console.error("Ganti kata sandi gagal:", error.message);
    return { error: "Kata sandi gagal diubah. Coba lagi." };
  }

  return {
    ok: true,
    message: "Kata sandi diperbarui. Gunakan kata sandi baru saat masuk berikutnya.",
  };
}

/**
 * Mulai pendaftaran 2FA (TOTP) untuk Oyabun. Mengembalikan QR dan secret
 * sekali saja; faktor baru berstatus belum terverifikasi sampai kode 6 digit
 * dikonfirmasi lewat `confirmMfaEnrollmentAction`.
 */
export async function startMfaEnrollmentAction(): Promise<MfaActionResult> {
  const current = await getCurrentUserWithPermissions();
  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun) {
    return { error: "Hanya Oyabun yang dapat mengaktifkan 2FA." };
  }

  const limit = checkRateLimit(`profile:mfa:start:${current.user.id}`, {
    limit: 5,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient();
  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError) {
    console.error("listFactors gagal:", factorsError.message);
    return { error: "Status 2FA tidak dapat dibaca. Coba lagi." };
  }

  if (factors.totp.length > 0) {
    return { error: "Verifikasi dua langkah sudah aktif." };
  }

  // Bersihkan faktor belum terverifikasi dari percobaan yang dibatalkan.
  for (const factor of factors.all) {
    if (factor.factor_type === "totp" && factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Jigokubara-Gumi",
    issuer: "Jigokubara-Gumi",
  });

  if (error) {
    console.error("mfa.enroll gagal:", error.message);
    return { error: mapMfaActionError(error.message) };
  }

  const totp = data?.totp;
  if (!data?.id || !totp?.qr_code || !totp?.secret) {
    return { error: "2FA gagal dimulai. Coba lagi." };
  }

  return {
    ok: true,
    factorId: data.id,
    qrCode: totp.qr_code,
    secret: totp.secret,
  };
}

/** Konfirmasi pendaftaran 2FA dengan kode 6 digit; sesi naik ke aal2. */
export async function confirmMfaEnrollmentAction(input: {
  factor_id: string;
  code: string;
}): Promise<MfaActionResult> {
  const current = await getCurrentUserWithPermissions();
  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun) {
    return { error: "Hanya Oyabun yang dapat mengaktifkan 2FA." };
  }

  const parsed = confirmMfaEnrollmentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const rateKey = `profile:mfa:code:${current.user.id}`;
  const limit = checkRateLimit(rateKey, {
    limit: 6,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan kode. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient();
  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError) {
    console.error("listFactors gagal:", factorsError.message);
    return { error: "Status 2FA tidak dapat dibaca. Coba lagi." };
  }

  const factor = factors.all.find(
    (item) =>
      item.id === parsed.data.factor_id && item.factor_type === "totp"
  );

  if (!factor) {
    return {
      error: "Sesi pendaftaran 2FA sudah tidak berlaku. Mulai ulang.",
    };
  }
  if (factor.status === "verified") {
    return { ok: true, message: "Verifikasi dua langkah sudah aktif." };
  }

  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: parsed.data.code,
  });

  if (error) {
    console.error(
      `Konfirmasi 2FA gagal: status=${error.status} code=${error.code ?? "-"}`
    );
    return { error: mapMfaActionError(error.message) };
  }

  await logMfaAudit(current.user.id, "member.mfa_enabled");
  return {
    ok: true,
    message:
      "Verifikasi dua langkah aktif. Kode 6 digit akan diminta saat masuk berikutnya.",
  };
}

/**
 * Nonaktifkan 2FA. Wajib menyertakan kode 6 digit yang valid dari
 * autentikator; semua faktor TOTP (termasuk yang belum terverifikasi) dihapus.
 */
export async function disableMfaAction(input: {
  code: string;
}): Promise<MfaActionResult> {
  const current = await getCurrentUserWithPermissions();
  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun) {
    return { error: "Hanya Oyabun yang dapat mengubah 2FA." };
  }

  const parsed = disableMfaSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const rateKey = `profile:mfa:code:${current.user.id}`;
  const limit = checkRateLimit(rateKey, {
    limit: 6,
    windowMs: 10 * 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan kode. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient();
  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError) {
    console.error("listFactors gagal:", factorsError.message);
    return { error: "Status 2FA tidak dapat dibaca. Coba lagi." };
  }

  if (factors.totp.length === 0) {
    return { error: "Verifikasi dua langkah belum aktif." };
  }

  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factors.totp[0].id,
    code: parsed.data.code,
  });

  if (verifyError) {
    console.error(
      `Verifikasi kode nonaktifkan 2FA gagal: status=${verifyError.status} code=${verifyError.code ?? "-"}`
    );
    return { error: mapMfaActionError(verifyError.message) };
  }

  const totpFactors = factors.all.filter(
    (factor) => factor.factor_type === "totp"
  );
  for (const factor of totpFactors) {
    const { error: unenrollError } = await supabase.auth.mfa.unenroll({
      factorId: factor.id,
    });
    if (unenrollError) {
      console.error("mfa.unenroll gagal:", unenrollError.message);
      return { error: "2FA gagal dinonaktifkan. Coba lagi." };
    }
  }

  await logMfaAudit(current.user.id, "member.mfa_disabled");
  return {
    ok: true,
    message: "Verifikasi dua langkah dinonaktifkan. Kode tidak diminta saat masuk.",
  };
}
