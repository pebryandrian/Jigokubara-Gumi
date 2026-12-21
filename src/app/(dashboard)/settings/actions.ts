"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/env";
import {
  isDiscordNotificationConfigured,
  sendDiscordTestNotification,
} from "@/lib/discord";
import { organizationSettingsSchema } from "@/lib/validations";

export type SettingsActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("pengelola pengaturan")) {
    return "Kamu tidak memiliki izin mengubah pengaturan organisasi.";
  }
  if (normalized.includes("tidak dikenal")) {
    return "Ada kunci pengaturan yang tidak dikenal.";
  }
  if (normalized.includes("nama organisasi")) {
    return "Nama organisasi harus 2 sampai 60 karakter.";
  }
  if (normalized.includes("tagline")) {
    return "Tagline maksimal 80 karakter.";
  }
  if (normalized.includes("url logo")) {
    return "URL logo harus diawali \"/\" atau \"http(s)://\".";
  }
  if (normalized.includes("kontak discord")) {
    return "Kontak Discord maksimal 120 karakter.";
  }
  if (normalized.includes("belum aktif") || normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }
  if (
    normalized.includes("could not find the function") ||
    normalized.includes("does not exist")
  ) {
    return "Fitur pengaturan belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC pengaturan gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

export async function saveOrganizationSettingsAction(input: {
  org_name: string;
  org_tagline: string;
  org_logo_url: string;
  contact_discord: string;
}): Promise<SettingsActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes("settings.manage")) {
    return { error: "Kamu tidak memiliki izin mengubah pengaturan organisasi." };
  }

  const parsed = organizationSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_organization_settings", {
    p_settings: parsed.data,
  });

  if (error) return { error: mapRpcError(error.message) };

  // Identitas organisasi tampil di shell, jadi seluruh layout ikut segar.
  revalidatePath("/", "layout");

  return { ok: true, message: "Pengaturan organisasi disimpan." };
}

export async function sendDiscordTestAction(): Promise<SettingsActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes("settings.manage")) {
    return { error: "Kamu tidak memiliki izin mengirim pesan uji Discord." };
  }
  if (!isDiscordNotificationConfigured()) {
    return {
      error:
        "DISCORD_WEBHOOK_URL belum diatur di environment. Tambahkan URL webhook Discord lalu deploy ulang.",
    };
  }

  const limit = checkRateLimit(`discord:test:${current.user.id}`, {
    limit: 3,
    windowMs: 60_000,
  });
  if (!limit.allowed) {
    return {
      error: `Terlalu banyak pesan uji. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
    };
  }

  const result = await sendDiscordTestNotification(getSiteUrl());
  if (!result.ok) {
    return { error: result.error ?? "Pesan uji gagal dikirim." };
  }

  return { ok: true, message: "Pesan uji terkirim ke Discord." };
}
