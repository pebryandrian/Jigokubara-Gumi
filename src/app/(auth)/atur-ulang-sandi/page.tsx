import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Atur Kata Sandi",
};

/**
 * Halaman ini hanya berguna bila pengguna datang lewat tautan pemulihan
 * Supabase (sesi sementara sudah dibuat oleh /auth/callback). Tanpa sesi,
 * tautan dianggap kedaluwarsa dan pengguna diarahkan meminta tautan baru.
 */
export default async function ResetPasswordPage() {
  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    redirect("/login?error=konfigurasi");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/lupa-sandi");
  }

  return <ResetPasswordForm />;
}
