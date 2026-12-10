"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl } from "@/lib/env";
import {
  checkRateLimit,
  getClientIp,
  resetRateLimit,
} from "@/lib/rate-limit";
import {
  loginSchema,
  registerSchema,
  type LoginInput,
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
  input: LoginInput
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
    console.error("signInWithPassword gagal:", {
      name: error.name,
      status: error.status,
      message: error.message,
      code: error.code,
    });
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

  redirect("/dashboard");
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