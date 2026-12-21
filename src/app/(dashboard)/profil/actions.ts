"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import { changePasswordSchema } from "@/lib/validations";

export type ProfileActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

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
