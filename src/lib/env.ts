const MISSING_ENV_MESSAGE =
  "Konfigurasi Supabase belum lengkap. Periksa berkas .env.local Anda.";

export function getSupabaseUrl() {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) {
    throw new Error(MISSING_ENV_MESSAGE);
  }
  return value;
}

export function getSupabaseAnonKey() {
  const value = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!value) {
    throw new Error(MISSING_ENV_MESSAGE);
  }
  return value;
}

export function getSiteUrl() {
  const value = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return value.replace(/\/$/, "");
}

export function isDiscordAuthEnabled() {
  return process.env.NEXT_PUBLIC_ENABLE_DISCORD_AUTH === "true";
}