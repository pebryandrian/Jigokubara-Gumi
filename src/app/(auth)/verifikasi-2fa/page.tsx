import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MFA_VERIFY_PATH, needsMfaChallenge, safeMfaNext } from "@/lib/mfa";
import { MfaVerifyForm } from "@/components/auth/mfa-verify-form";

export const metadata: Metadata = {
  title: "Verifikasi 2FA",
};

export const dynamic = "force-dynamic";

interface VerifyMfaPageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function VerifyMfaPage({
  searchParams,
}: VerifyMfaPageProps) {
  const params = await searchParams;
  const next = safeMfaNext(params.next);

  const supabase = await createClient().catch(() => null);
  if (!supabase) {
    redirect("/login?error=konfigurasi");
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect(`/login?next=${encodeURIComponent(MFA_VERIFY_PATH)}`);
  }

  const { data: profileData, error: profileError } = await supabase
    .from("profiles")
    .select("status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profileData) {
    redirect("/auth-error?alasan=profil");
  }

  if ((profileData as { status?: string }).status !== "active") {
    redirect("/pending");
  }

  const { data: factors, error: factorsError } =
    await supabase.auth.mfa.listFactors();

  if (factorsError) {
    redirect("/auth-error?alasan=sesi");
  }

  if (!factors || factors.totp.length === 0) {
    redirect(next);
  }

  const { data: assurance, error: assuranceError } =
    await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  if (assuranceError) {
    redirect("/auth-error?alasan=sesi");
  }

  if (!needsMfaChallenge(assurance)) {
    redirect(next);
  }

  return <MfaVerifyForm nextPath={next} email={user.email ?? null} />;
}
