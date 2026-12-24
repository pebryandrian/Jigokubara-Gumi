"use client";

import { useEffect } from "react";

const RECOVERY_TARGET = "/atur-ulang-sandi";

/**
 * Penangkap sesi pemulihan kata sandi.
 *
 * Tautan email Supabase bisa mendarat di halaman mana pun yang diizinkan
 * (Site URL), dengan token di fragmen URL (`#access_token=…&type=recovery`).
 * Fragmen tidak pernah dikirim ke server, jadi middleware tidak bisa
 * menanganinya. Komponen ini membaca fragmen di peramban, menyimpan sesi,
 * lalu memuat ulang ke halaman atur ulang sandi.
 *
 * Sengaja memakai `window.location.replace`, bukan `router.replace`: cookie
 * sesi harus ikut terkirim pada permintaan berikutnya. Navigasi RSC dapat
 * berjalan sebelum cookie tersimpan sehingga server melihat pengguna tanpa
 * sesi dan halaman tampil kosong.
 *
 * Juga menangani alur PKCE (`?code=…`) yang mendarat di luar /auth/callback:
 * kode diteruskan ke rute callback agar ditukar menjadi sesi.
 */
export function RecoveryCatcher() {
  useEffect(() => {
    const { hash, search, pathname, origin } = window.location;

    // 1. Alur implisit: token di fragmen. Ditangani lebih dulu karena bisa
    //    mendarat di halaman mana pun, termasuk /atur-ulang-sandi sendiri.
    if (hash.includes("access_token=")) {
      const params = new URLSearchParams(hash.replace(/^#/, ""));
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      const type = params.get("type");

      if (accessToken && refreshToken && type === "recovery") {
        // Supabase browser client berat (~68 KB gzip). Dimuat malas hanya
        // saat fragmen pemulihan benar-benar ada, agar tidak ikut ke setiap
        // halaman.
        void import("@/lib/supabase/client").then(({ createClient }) => {
          const supabase = createClient();
          return supabase.auth
            .setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            })
            .then(({ error }) => {
              window.location.replace(
                error
                  ? `${origin}/login?error=auth`
                  : `${origin}${RECOVERY_TARGET}`
              );
            });
        });
        return;
      }
    }

    // Sudah di halaman tujuan dan tidak ada token: tidak perlu bertindak.
    if (pathname === RECOVERY_TARGET) return;

    // 2. Alur PKCE yang mendarat di luar /auth/callback.
    const query = new URLSearchParams(search);
    const code = query.get("code");
    if (code && pathname !== "/auth/callback" && pathname !== "/auth/confirm") {
      const next = query.get("next") ?? RECOVERY_TARGET;
      window.location.replace(
        `${origin}/auth/callback?code=${encodeURIComponent(code)}&next=${encodeURIComponent(next)}`
      );
    }
  }, []);

  return null;
}
