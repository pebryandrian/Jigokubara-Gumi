import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/env";
import { isMissingSessionError } from "@/lib/supabase/session-error";
import {
  MFA_VERIFY_PATH,
  needsMfaChallenge,
  safeMfaNext,
} from "@/lib/mfa";

const AUTH_ROUTES = ["/login", "/register", "/pending"];
const PASSWORD_ROUTES = ["/lupa-sandi", "/atur-ulang-sandi"];
const PUBLIC_ROUTES = [
  "/",
  "/login",
  "/register",
  "/auth-error",
  ...PASSWORD_ROUTES,
];
const AUTH_CALLBACK_PREFIX = "/auth/";

const SUPABASE_TIMEOUT_MS = 10_000;

const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
  });

function isAuthCallback(pathname: string) {
  return pathname.startsWith(AUTH_CALLBACK_PREFIX);
}

/**
 * Halaman yang boleh dibuka dengan sesi aal1 (belum lolos 2FA) supaya
 * pengguna bisa masuk, melihat status, memulihkan sandi, atau justru
 * menyelesaikan verifikasi. Halaman internal lain wajib aal2.
 */
const MFA_EXEMPT_ROUTES = [
  MFA_VERIFY_PATH,
  ...AUTH_ROUTES,
  ...PASSWORD_ROUTES,
  "/auth-error",
];

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  let response = NextResponse.next({ request });

  let supabaseUrl: string;
  let supabaseAnonKey: string;

  try {
    supabaseUrl = getSupabaseUrl();
    supabaseAnonKey = getSupabaseAnonKey();
  } catch {
    if (pathname === "/login" || pathname === "/") {
      return response;
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=konfigurasi";
    return NextResponse.redirect(url);
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: fetchWithTimeout },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError && !isMissingSessionError(userError)) {
      if (pathname === "/auth-error") return response;
      const url = request.nextUrl.clone();
      url.pathname = "/auth-error";
      url.search = "?alasan=sesi";
      return NextResponse.redirect(url);
    }

    if (!user) {
      if (PUBLIC_ROUTES.includes(pathname) || isAuthCallback(pathname)) {
        return response;
      }

      const url = request.nextUrl.clone();
      url.pathname = "/login";
      // Sertakan query agar filter/tab yang sedang dibuka tidak hilang
      // setelah pengguna masuk.
      url.search =
        pathname === "/"
          ? ""
          : `?next=${encodeURIComponent(
              `${request.nextUrl.pathname}${request.nextUrl.search}`
            )}`;
      return NextResponse.redirect(url);
    }

    /**
     * Akun dengan faktor TOTP terverifikasi wajib menaikkan sesi ke aal2
     * (verifikasi 2FA) sebelum membuka halaman internal. Pemeriksaan ini
     * memakai sesi lokal (tanpa permintaan jaringan tambahan).
     */
    const { data: assurance, error: assuranceError } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (assuranceError) {
      if (pathname === "/auth-error") return response;
      const url = request.nextUrl.clone();
      url.pathname = "/auth-error";
      url.search = "?alasan=sesi";
      return NextResponse.redirect(url);
    }

    if (
      needsMfaChallenge(assurance) &&
      !MFA_EXEMPT_ROUTES.includes(pathname) &&
      !isAuthCallback(pathname)
    ) {
      const url = request.nextUrl.clone();
      url.pathname = MFA_VERIFY_PATH;
      url.search = "";
      const target = safeMfaNext(`${pathname}${request.nextUrl.search}`);
      if (target !== "/dashboard") {
        url.searchParams.set("next", target);
      }
      return NextResponse.redirect(url);
    }

    /**
     * Status profil hanya dibutuhkan untuk memutuskan pengalihan di halaman
     * masuk/daftar/beranda. Halaman internal sudah memeriksanya sendiri lewat
     * `requireActiveMember()` di layout. Melewati query ini pada halaman
     * internal memangkas satu perjalanan database pada setiap navigasi.
     */
    const needsStatus =
      AUTH_ROUTES.includes(pathname) || pathname === "/";

    if (!needsStatus) {
      return response;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("status")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError) {
      if (pathname === "/auth-error") return response;
      const url = request.nextUrl.clone();
      url.pathname = "/auth-error";
      url.search = "?alasan=profil";
      return NextResponse.redirect(url);
    }

    if (!profile) {
      if (pathname === "/auth-error") return response;
      const url = request.nextUrl.clone();
      url.pathname = "/auth-error";
      url.search = "?alasan=profil";
      return NextResponse.redirect(url);
    }

    const isActive = profile.status === "active";

    if (isActive) {
      if (AUTH_ROUTES.includes(pathname) || pathname === "/") {
        const url = request.nextUrl.clone();
        url.pathname = "/dashboard";
        url.search = "";
        return NextResponse.redirect(url);
      }

      return response;
    }

    // Pengguna belum aktif: hanya boleh membuka /pending, /auth-error,
    // halaman pemulihan kata sandi, dan callback auth.
    const allowedForInactive =
      pathname === "/pending" ||
      pathname === "/auth-error" ||
      PASSWORD_ROUTES.includes(pathname) ||
      isAuthCallback(pathname);

    if (!allowedForInactive) {
      const url = request.nextUrl.clone();
      url.pathname = "/pending";
      url.search = "";
      return NextResponse.redirect(url);
    }

    return response;
  } catch {
    if (pathname === "/auth-error") return response;

    const url = request.nextUrl.clone();
    url.pathname = "/auth-error";
    url.search = "?alasan=sesi";
    return NextResponse.redirect(url);
  }
}