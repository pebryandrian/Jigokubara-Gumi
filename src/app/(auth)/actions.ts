"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl } from "@/lib/env";
import { notifyMemberRegistered } from "@/lib/discord-events";
import { mfaVerifyHref, needsMfaChallenge } from "@/lib/mfa";
import { safeNextPath } from "@/lib/redirect";
import {
  checkRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/rate-limit";
import {
  loginSchema,
  newPasswordSchema,
  passwordResetRequestSchema,
  registerSchema,
  type LoginInput,
  type NewPasswordInput,
  type PasswordResetRequestInput,
  type RegisterInput,
} from "@/lib/validations";

export type AuthActionResult = {
  error?: string;
  success?: boolean;
  message?: string;
};

function mapAuthError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("invalid login credentials")) {
    return "Email atau kata sandi salah.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Email belum dikonfirmasi. Periksa kotak masuk Anda.";
  }
  if (
    normalized.includes("already registered") ||
    normalized.includes("already been registered")
  ) {
    return "Email sudah terdaftar. Silakan masuk.";
  }
  if (
    normalized.includes("duplicate key") ||
    normalized.includes("username")
  ) {
    return "Username sudah digunakan. Pilih username lain.";
  }
  if (normalized.includes("rate limit") || normalized.includes("too many")) {
    return "Terlalu banyak percobaan. Coba lagi beberapa saat lagi.";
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
  if (normalized.includes("password")) {
    return "Kata sandi tidak memenuhi ketentuan. Gunakan minimal 8 karakter.";
  }

  return "Terjadi kesalahan. Silakan coba lagi.";
}

export async function loginAction(
  input: LoginInput,
  next?: string | null
): Promise<AuthActionResult> {
  const parsed = loginSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  const email = parsed.data.email.toLowerCase();
  const rateKey = `login:${ip}:${email}`;
  const limit = checkRateLimit(rateKey, {
    limit: 5,
    windowMs: 15 * 60 * 1000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return {
      error:
        "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem.",
    };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error) {
    console.error(
      `signInWithPassword gagal: name=${error.name} status=${error.status} message=${error.message}`
    );
    return { error: mapAuthError(error.message) };
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    await supabase.auth.signOut();
    return {
      error:
        "Sesi tidak dapat diverifikasi. Akses ditolak demi keamanan. Silakan coba lagi.",
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    await supabase.auth.signOut();
    return {
      error:
        "Profil tidak dapat dibaca. Akses ditolak demi keamanan. Hubungi Oyabun.",
    };
  }

  resetRateLimit(rateKey);

  if (profile.status !== "active") {
    redirect("/pending");
  }

  // Kembalikan pengguna ke halaman yang tadi dituju (mis. tautan dalam
  // menuju /persetujuan), bukan selalu ke dashboard.
  const target = safeNextPath(next, "/dashboard") ?? "/dashboard";

  // Akun dengan 2FA (faktor TOTP terverifikasi) wajib menyelesaikan kode
  // 6 digit dulu; sesi password baru berada di aal1.
  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assuranceError) {
    console.error("Gagal memeriksa level 2FA saat masuk:", assuranceError.message);
  }
  if (assuranceError || needsMfaChallenge(assurance)) {
    redirect(mfaVerifyHref(target));
  }

  redirect(target);
}

export async function registerAction(
  input: RegisterInput
): Promise<AuthActionResult> {
  const parsed = registerSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  const limit = checkRateLimit(`register:${ip}`, {
    limit: 5,
    windowMs: 60 * 60 * 1000,
  });

  if (!limit.allowed) {
    return {
      error:
        "Terlalu banyak percobaan pendaftaran. Coba lagi dalam 1 jam atau hubungi Oyabun.",
    };
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return {
      error:
        "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem.",
    };
  }

  const { ic_name, email, password } = parsed.data;
  const username = parsed.data.username.toLowerCase();

  const { data: usernameAvailable } = await supabase.rpc(
    "is_username_available",
    { p_username: username }
  );

  if (usernameAvailable === false) {
    return { error: "Username sudah digunakan. Pilih username lain." };
  }

  const { data, error } = await supabase.auth.signUp({
    email: email.toLowerCase(),
    password,
    options: {
      data: {
        ic_name,
        username,
      },
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/pending`,
    },
  });

  if (error) {
    return { error: mapAuthError(error.message) };
  }

  // Supabase mengembalikan user dengan identities kosong bila email sudah
  // terdaftar; jangan kabarkan pendaftaran palsu ke Discord.
  const identities = data.user?.identities;
  const isNewUser =
    Boolean(data.user) && (!identities || identities.length > 0);

  if (isNewUser) {
    try {
      notifyMemberRegistered({ name: ic_name, username });
    } catch (notifyError) {
      console.error("Notifikasi Discord (pendaftaran) gagal disiapkan:", notifyError);
    }
  }

  if (data.session) {
    redirect("/pending");
  }

  return {
    success: true,
    message:
      "Pendaftaran berhasil. Cek email Anda untuk konfirmasi, lalu tunggu persetujuan Oyabun.",
  };
}

export async function logoutAction() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // Jika konfigurasi server bermasalah, tetap arahkan keluar dari area internal.
  }
  redirect("/login");
}

/**
 * Kirim tautan atur ulang kata sandi. Jawaban selalu sama, baik email
 * terdaftar maupun tidak, supaya tidak bisa dipakai menebak akun.
 */
export async function requestPasswordResetAction(
  input: PasswordResetRequestInput
): Promise<AuthActionResult> {
  const parsed = passwordResetRequestSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const requestHeaders = await headers();
  const ip = getClientIp(requestHeaders);
  const email = parsed.data.email.toLowerCase();
  const limit = checkRateLimit(`reset:${ip}:${email}`, {
    limit: 3,
    windowMs: 60 * 60 * 1000,
  });

  if (!limit.allowed) {
    return {
      error: `Terlalu banyak permintaan. Coba lagi dalam ${Math.ceil(
        limit.retryAfterSeconds / 60
      )} menit.`,
    };
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return {
      error: "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem.",
    };
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${getSiteUrl()}/auth/callback?next=/atur-ulang-sandi`,
  });

  if (error) {
    const message = mapAuthError(error.message);

    // Galat koneksi dan batas laju layanan perlu disampaikan apa adanya
    // agar pengguna tahu harus menunggu, bukan salah mengetik email.
    if (
      message.includes("koneksi") ||
      message.includes("Terlalu banyak")
    ) {
      return { error: message };
    }
  }

  return {
    success: true,
    message:
      "Jika email itu terdaftar, tautan atur ulang sudah dikirim. Periksa kotak masuk dan folder spam.",
  };
}

/** Simpan kata sandi baru dari tautan pemulihan, lalu minta masuk ulang. */
export async function updatePasswordAction(
  input: NewPasswordInput
): Promise<AuthActionResult> {
  const parsed = newPasswordSchema.safeParse(input);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    return {
      error: "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem.",
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      error:
        "Tautan pemulihan sudah kedaluwarsa. Minta tautan baru lewat halaman Lupa Kata Sandi.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    console.error(
      `updateUser(password) gagal: name=${error.name} status=${error.status} message=${error.message}`
    );
    return { error: mapAuthError(error.message) };
  }

  // Setelah sandi berubah, sesi pemulihan diakhiri agar pengguna masuk
  // dengan kata sandi baru. Ini juga mencegah sesi lama tetap terbuka.
  await supabase.auth.signOut();
  redirect("/login?pesan=sandi");
}
