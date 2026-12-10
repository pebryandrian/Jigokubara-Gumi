"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import {
  archiveDocumentIdSchema,
  archiveDocumentSchema,
} from "@/lib/validations";

export type ArchiveActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
  id?: string;
};

function mapRpcError(message: string) {
  const normalized = message.toLowerCase();

  if (normalized.includes("pengelola arsip")) {
    return "Kamu tidak memiliki izin mengelola arsip.";
  }
  if (normalized.includes("judul dokumen")) {
    return "Judul dokumen harus 3 sampai 120 karakter.";
  }
  if (normalized.includes("kategori arsip")) {
    return "Kategori arsip tidak dikenal.";
  }
  if (normalized.includes("ukuran berkas")) {
    return "Ukuran berkas maksimal 20 MB.";
  }
  if (normalized.includes("wajib diunggah")) {
    return "Pilih berkas yang akan diunggah.";
  }
  if (normalized.includes("tidak valid")) {
    return "Berkas arsip tidak valid. Unggah ulang berkasnya.";
  }
  if (normalized.includes("tidak ditemukan")) {
    return "Dokumen arsip tidak ditemukan. Muat ulang halaman.";
  }
  if (normalized.includes("belum aktif") || normalized.includes("anggota aktif")) {
    return "Akun belum aktif.";
  }
  if (
    normalized.includes("could not find the function") ||
    normalized.includes("does not exist")
  ) {
    return "Fitur arsip belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.";
  }

  console.error("RPC arsip gagal:", message);
  return "Tindakan gagal diproses. Coba lagi atau periksa audit log.";
}

function revalidateArchives() {
  revalidatePath("/archives");
  revalidatePath("/audit-log");
  revalidatePath("/master/audit");
}

export async function saveArchiveDocumentAction(input: {
  id?: string;
  title: string;
  category: "Dokumen" | "Peraturan" | "Keuangan" | "Lainnya";
  description?: string;
  file_path?: string;
  file_name?: string;
  file_size?: number;
  mime_type?: string;
}): Promise<ArchiveActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }
  if (!current.isOyabun && !current.permissions.includes("archives.manage")) {
    return { error: "Kamu tidak memiliki izin mengelola arsip." };
  }

  const parsed = archiveDocumentSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_archive_document", {
    p_id: parsed.data.id ?? null,
    p_title: parsed.data.title,
    p_category: parsed.data.category,
    p_description: parsed.data.description ?? null,
    p_file_path: parsed.data.file_path ?? null,
    p_file_name: parsed.data.file_name ?? null,
    p_file_size: parsed.data.file_size ?? 0,
    p_mime_type: parsed.data.mime_type ?? null,
  });

  if (error) return { error: mapRpcError(error.message) };

  revalidateArchives();
  return {
    ok: true,
    id: typeof data === "string" ? data : undefined,
    message: parsed.data.id ? "Dokumen diperbarui." : "Dokumen diarsipkan.",
  };
}

export async function deleteArchiveDocumentAction(input: {
  id: string;
}): Promise<ArchiveActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (!current.isOyabun && !current.permissions.includes("archives.manage")) {
    return { error: "Kamu tidak memiliki izin mengelola arsip." };
  }

  const parsed = archiveDocumentIdSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_archive_document", {
    p_id: parsed.data.id,
  });

  if (error) return { error: mapRpcError(error.message) };

  // Metadata sudah terhapus; berkas di storage dibersihkan bila ada.
  const path = typeof data === "string" ? data : null;
  if (path) {
    const { error: storageError } = await supabase.storage
      .from("arsip")
      .remove([path]);

    if (storageError) {
      console.error("Gagal menghapus berkas arsip:", storageError.message);
    }
  }

  revalidateArchives();
  return { ok: true, message: "Dokumen arsip dihapus." };
}
