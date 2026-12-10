import "server-only";

import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/env";

/**
 * Timeout untuk setiap permintaan ke Supabase.
 * Jaringan yang tidak stabil dapat membuat fetch menggantung tanpa batas,
 * sehingga halaman atau server action tampak "memuat" selamanya.
 * Dengan timeout, kegagalan muncul cepat dan bisa ditangani.
 */
const SUPABASE_TIMEOUT_MS = 15_000;

const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
  });

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    global: { fetch: fetchWithTimeout },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components tidak dapat menulis cookie. Sesi diperbarui oleh middleware.
        }
      },
    },
  });
}
