/**
 * Membedakan "belum punya sesi" dari "sesi bermasalah".
 *
 * Cookie `sb-*-auth-token` bisa tertinggal di peramban setelah sesi dihapus
 * di server (logout di perangkat lain, akun dibuat ulang, atau token
 * kedaluwarsa). Supabase membalasnya dengan `AuthApiError` berkode
 * `refresh_token_not_found`, bukan `AuthSessionMissingError`.
 *
 * Tanpa pemetaan ini, pengguna dengan cookie basi dilempar ke `/auth-error`
 * ("gangguan sistem") padahal sebenarnya cukup diminta masuk lagi.
 */
export function isMissingSessionError(error: {
  name?: string;
  code?: string;
  message?: string;
} | null | undefined): boolean {
  if (!error) return true;
  if (error.name === "AuthSessionMissingError") return true;
  if (error.code === "refresh_token_not_found") return true;
  return /refresh.?token/i.test(error.message ?? "");
}
