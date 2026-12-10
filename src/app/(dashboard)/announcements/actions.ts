"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import {
  announcementIdSchema,
  announcementSchema,
} from "@/lib/validations";

export type AnnouncementActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("pengelola pengumuman")) {
    return "Kamu tidak memiliki izin mengelola pengumuman.";
  }
  if (normalized.includes("judul")) {
    return "Judul pengumuman harus 3 sampai 120 karakter.";
  }
  if (normalized.includes("isi pengumuman")) {
    return "Isi pengumuman harus 5 sampai 4000 karakter.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Pengumuman tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("belum aktif") || normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }
  if (
    normalized.includes("could not find the function") ||
    normalized.includes("does not exist")
  ) {
    return "Fitur pengumuman belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC pengumuman gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateAnnouncements() {
  revalidatePath("/announcements");
  revalidatePath("/dashboard");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

export async function saveAnnouncementAction(input: {
  id?: string;
  title: string;
  body: string;
  is_pinned?: boolean;
}): Promise<AnnouncementActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (
    !current.isOyabun &&
    !current.permissions.includes("announcements.manage")
  ) {
    return { error: "Kamu tidak memiliki izin mengelola pengumuman." };
  }

  const parsed = announcementSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_announcement", {
    p_id: parsed.data.id ?? null,
    p_title: parsed.data.title,
    p_body: parsed.data.body,
    p_pinned: parsed.data.is_pinned ?? false,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateAnnouncements();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: parsed.data.id
      ? "Pengumuman diperbarui."
      : "Pengumuman diterbitkan.",
  };
}

export async function deleteAnnouncementAction(input: {
  id: string;
}): Promise<AnnouncementActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (
    !current.isOyabun &&
    !current.permissions.includes("announcements.manage")
  ) {
    return { error: "Kamu tidak memiliki izin mengelola pengumuman." };
  }

  const parsed = announcementIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_announcement", {
    p_id: parsed.data.id,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateAnnouncements();
  return { ok: true, message: "Pengumuman dihapus." };
}
