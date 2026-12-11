import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { isDiscordAuthEnabled } from "@/lib/env";

export const metadata: Metadata = {
  title: "Masuk",
};

interface LoginPageProps {
  searchParams: Promise<{ error?: string; pesan?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const configError =
    params.error === "konfigurasi"
      ? "Konfigurasi Supabase belum lengkap. Hubungi pengelola sistem."
      : params.error === "auth"
        ? "Tautan konfirmasi tidak valid atau sudah kedaluwarsa. Coba masuk atau daftar ulang."
        : undefined;
  const successMessage =
    params.pesan === "sandi"
      ? "Kata sandi baru tersimpan. Silakan masuk dengan kata sandi tersebut."
      : undefined;

  return (
    <LoginForm
      discordEnabled={isDiscordAuthEnabled()}
      configError={configError}
      successMessage={successMessage}
    />
  );
}