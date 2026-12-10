"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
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
