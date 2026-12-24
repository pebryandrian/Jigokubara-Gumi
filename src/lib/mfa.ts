/**
 * Bantuan verifikasi dua langkah (2FA/TOTP) yang aman dipakai di proxy
 * maupun server component. Modul murni tanpa Next.js/Supabase agar bisa
 * diuji langsung (lihat `scripts/mfa-test.mjs`).
 */

export const MFA_VERIFY_PATH = "/verifikasi-2fa";

export interface MfaFactorLike {
  id?: string;
  factor_type?: string;
  status?: string;
}

export interface AssuranceLike {
  currentLevel?: string | null;
  nextLevel?: string | null;
}

/** True bila pengguna punya minimal satu faktor TOTP yang sudah terverifikasi. */
export function hasVerifiedTotp(
  user: { factors?: MfaFactorLike[] | null } | null | undefined
): boolean {
  return Boolean(
    user?.factors?.some(
      (factor) =>
        factor.factor_type === "totp" && factor.status === "verified"
    )
  );
}

/**
 * True bila sesi saat ini masih aal1 padahal akun punya faktor terverifikasi
 * (sesi wajib dinaikkan ke aal2 dengan kode 6 digit).
 */
export function needsMfaChallenge(
  level: AssuranceLike | null | undefined
): boolean {
  return level?.nextLevel === "aal2" && level?.currentLevel !== "aal2";
}

const BLOCKED_NEXT_PREFIXES = [
  MFA_VERIFY_PATH,
  "/login",
  "/register",
  "/lupa-sandi",
  "/atur-ulang-sandi",
  "/auth",
];

/**
 * Tujuan setelah verifikasi 2FA: hanya path internal yang aman dan bukan
 * halaman autentikasi/verifikasi itu sendiri (mencegah loop dan open redirect).
 */
export function safeMfaNext(value: string | null | undefined): string {
  const fallback = "/dashboard";
  if (!value) return fallback;

  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return fallback;
  if (trimmed === "/") return fallback;

  for (const prefix of BLOCKED_NEXT_PREFIXES) {
    if (
      trimmed === prefix ||
      trimmed.startsWith(`${prefix}/`) ||
      trimmed.startsWith(`${prefix}?`)
    ) {
      return fallback;
    }
  }

  return trimmed;
}

/** URL halaman verifikasi 2FA dengan tujuan berikutnya yang aman. */
export function mfaVerifyHref(next: string | null | undefined): string {
  const target = safeMfaNext(next);
  return target === "/dashboard"
    ? MFA_VERIFY_PATH
    : `${MFA_VERIFY_PATH}?next=${encodeURIComponent(target)}`;
}
