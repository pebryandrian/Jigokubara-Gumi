import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { RecoveryGate } from "@/components/auth/recovery-gate";

export const metadata: Metadata = {
  title: "Atur Kata Sandi",
};

/**
 * Halaman ini hanya berguna bila pengguna datang lewat tautan pemulihan
 * Supabase. Tautan membawa token di fragmen URL yang tidak terlihat server,
 * jadi permintaan pertama selalu tampak "tanpa sesi": saat itu `RecoveryGate`
 * menunggu `RecoveryCatcher` menyimpan sesi lalu memuat ulang halaman.
 * Bila memang tidak ada token, pengguna diarahkan ke `/lupa-sandi`.
 */
export default async function ResetPasswordPage() {
  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    redirect("/login?error=konfigurasi");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return user ? <ResetPasswordForm /> : <RecoveryGate />;
}
