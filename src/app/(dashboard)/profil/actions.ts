"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import { changePasswordSchema, myProfileSchema } from "@/lib/validations";

export type ProfileActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

export async function updateMyProfileAction(input: {
  ic_name: string;
  username: string;
}): Promise<ProfileActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const parsed = myProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const limit = checkRateLimit(`profile:update:${current.user.id}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak perubahan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_profile", {
    p_ic_name: parsed.data.ic_name,
    p_username: parsed.data.username.toLowerCase(),
  });

  if (error) {
    const normalized = error.message.toLowerCase();

    if (normalized.includes("username sudah")) {
      return { error: "Username sudah dipakai anggota lain." };
    }
    if (normalized.includes("nama ic")) {
      return { error: "Nama IC harus 3 sampai 60 karakter." };
    }
    if (normalized.includes("username hanya")) {
      return {
        error:
          "Username hanya boleh berisi huruf, angka, titik, dan garis bawah (3-24 karakter).",
      };
    }
    if (normalized.includes("anggota aktif")) {
      return { error: "Akun belum aktif." };
    }
    if (
      normalized.includes("could not find the function") ||
      normalized.includes("does not exist")
    ) {
      return {
        error:
          "Fitur ubah profil belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.",
      };
    }

    console.error("RPC ubah profil gagal:", error.message);
    return { error: "Profil gagal disimpan. Coba lagi." };
  }

  revalidatePath("/profil");
  revalidatePath("/dashboard");
  revalidatePath("/organization");
  return { ok: true, message: "Profil diperbarui." };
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
