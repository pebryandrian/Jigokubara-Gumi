import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Tautan pemulihan kata sandi lewat `token_hash`.
 *
 * Berbeda dengan /auth/callback (alur PKCE yang butuh cookie verifier di
 * peramban yang sama), rute ini bisa dibuka dari perangkat mana pun karena
 * token diverifikasi langsung ke Supabase. Aktifkan dengan mengubah template
 * email "Reset Password" di Supabase menjadi:
 *
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/atur-ulang-sandi
 *
 * Template bawaan ({{ .ConfirmationURL }}) tetap berfungsi lewat
 * /auth/callback selama tautan dibuka di peramban yang sama.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type");
  const nextParam = searchParams.get("next") ?? "/atur-ulang-sandi";
  const next =
    nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/atur-ulang-sandi";

  if (tokenHash && type === "recovery") {
    const supabase = await createClient().catch(() => null);

    if (supabase) {
      const { error } = await supabase.auth.verifyOtp({
        type: "recovery",
        token_hash: tokenHash,
      });

      if (!error) {
        return NextResponse.redirect(`${origin}${next}`);
      }
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
