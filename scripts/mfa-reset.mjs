// Reset paksa 2FA (TOTP) untuk sebuah akun, mis. bila ponsel autentikator
// Oyabun hilang. Memakai service role key dari .env.local (atau environment).
//
//   npm run mfa:reset -- oyabun@contoh.com --ya
//
// Semua faktor TOTP akun dihapus lewat Supabase Admin API dan seluruh sesi
// akun tersebut dikeluarkan. Setelah reset, pemilik dapat masuk dengan kata
// sandi lalu mendaftarkan ulang 2FA di Profil Saya.

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  const fromFile = {};

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const index = trimmed.indexOf("=");
      fromFile[trimmed.slice(0, index).trim()] = trimmed
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }

  return { ...fromFile, ...process.env };
}

const env = loadEnv();
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
const args = process.argv.slice(2);
const email = args.find((arg) => !arg.startsWith("--"))?.trim().toLowerCase();
const confirmed = args.includes("--ya");

if (!url || !key) {
  console.error(
    "NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib tersedia."
  );
  process.exit(1);
}

if (!email || !confirmed) {
  console.error(
    "Reset 2FA akan menghapus faktor TOTP dan mengeluarkan semua sesi akun.\n" +
      "Pakai: npm run mfa:reset -- email@contoh.com --ya"
  );
  process.exit(1);
}

const admin = createClient(url, key, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

async function findUserByEmail(target) {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });

    if (error) throw new Error(`Gagal membaca daftar pengguna: ${error.message}`);

    const users = data?.users ?? [];
    const found = users.find(
      (user) => (user.email ?? "").toLowerCase() === target
    );
    if (found) return found;
    if (users.length < 1000) break;
  }

  return null;
}

try {
  const user = await findUserByEmail(email);
  if (!user) {
    console.error(`Akun dengan email ${email} tidak ditemukan di Supabase Auth.`);
    process.exit(1);
  }

  const { data, error } = await admin.auth.admin.mfa.listFactors({
    userId: user.id,
  });
  if (error) {
    throw new Error(`Gagal membaca faktor 2FA: ${error.message}`);
  }

  const totpFactors = (data?.factors ?? []).filter(
    (factor) => factor.factor_type === "totp"
  );

  if (totpFactors.length === 0) {
    console.log(`Akun ${email} tidak memiliki faktor 2FA TOTP.`);
  } else {
    for (const factor of totpFactors) {
      const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({
        userId: user.id,
        id: factor.id,
      });
      if (deleteError) {
        throw new Error(`Gagal menghapus faktor: ${deleteError.message}`);
      }
    }

    console.log(
      `2FA dinonaktifkan untuk ${email}: ${totpFactors.length} faktor dihapus. Semua sesi akun ini telah dikeluarkan.`
    );
  }
} catch (error) {
  console.error(
    "Reset 2FA gagal:",
    error instanceof Error ? error.message : error
  );
  process.exit(1);
}
