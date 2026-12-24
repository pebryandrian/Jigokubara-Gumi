"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  checkRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/rate-limit";
import { verifyMfaSchema } from "@/lib/validations";
import { needsMfaChallenge, safeMfaNext } from "@/lib/mfa";

export type MfaVerifyActionResult = {
  ok?: boolean;
  error?: string;
  /** Tujuan aman setelah verifikasi berhasil. */
  next?: string;
};

function mapMfaVerifyError(message: string): string {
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

/**
 * Menaikkan sesi aal1 menjadi aal2 dengan kode TOTP 6 digit.
 * Cookie sesi baru (aal2) ditulis oleh server action ini.
 */
export async function verifyMfaCodeAction(input: {
  code: string;
  next?: string | null;
}): Promise<MfaVerifyActionResult> {
  const parsed = verifyMfaSchema.safeParse({
    code: input.code,
    next: input.next ?? null,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Kode tidak valid." };
  }

  const supabase = await createClient().catch(() => null);
  if (!supabase) {
    return {
      error: "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem.",
    };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const { data: profileData, error: profileError } = await supabase
    .from("profiles")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profileData) {
    return { error: "Profil tidak dapat dibaca. Silakan masuk ulang." };
  }
  if ((profileData as { status?: string }).status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  const rateKey = `mfa-verify:${ip}:${user.id}`;
  const limit = checkRateLimit(rateKey, {
    limit: 6,
    windowMs: 5 * 60 * 1000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan kode. Coba lagi dalam ${Math.max(
        1,
        Math.ceil(limit.retryAfterSeconds / 60)
      )} menit.`,
    };
  }

  const next = safeMfaNext(parsed.data.next);

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (assuranceError) {
    return { error: "Status 2FA tidak dapat dibaca. Coba lagi." };
  }
  if (!needsMfaChallenge(assurance)) {
    return { ok: true, next };
  }

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError) {
    return { error: "Faktor 2FA tidak dapat dibaca. Coba lagi." };
  }

  const factor = factors.totp[0];
  if (!factor) {
    return { ok: true, next };
  }

  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: parsed.data.code,
  });

  if (error) {
    console.error(
      `mfa.challengeAndVerify gagal: status=${error.status} code=${error.code ?? "-"}`
    );
    return { error: mapMfaVerifyError(error.message) };
  }

  resetRateLimit(rateKey);
  return { ok: true, next };
}
