import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { ArchiveCategory, ArchiveDocument } from "@/types";

export const ARCHIVE_BUCKET = "arsip";

export interface ArchiveListResult {
  items: ArchiveDocument[];
  error?: string;
  /** True bila tabel belum ada (migrasi 0023 belum dijalankan). */
  needsSetup?: boolean;
}

const COLUMNS =
  "id, title, category, description, file_path, file_name, file_size, mime_type, uploaded_by, created_at, updated_at";

function sanitizeSearch(value: string) {
  return value.replace(/[%,()"'\\]/g, "").trim();
}

async function withSignedUrls(rows: ArchiveDocument[]): Promise<ArchiveDocument[]> {
  if (rows.length === 0) return rows;

  const supabase = await createClient();
  const paths = [...new Set(rows.map((row) => row.file_path))];

  const { data, error } = await supabase.storage
    .from(ARCHIVE_BUCKET)
    .createSignedUrls(paths, 60 * 60);

  if (error || !data) {
    // Bucket belum ada: metadata tetap tampil tanpa tautan unduh.
    return rows.map((row) => ({ ...row, file_url: null }));
  }

  const urls = new Map<string, string>();
  for (const entry of data) {
    if (entry.path && entry.signedUrl) urls.set(entry.path, entry.signedUrl);
  }

  return rows.map((row) => ({
    ...row,
    file_url: urls.get(row.file_path) ?? null,
  }));
}

async function attachUploaders(
  rows: ArchiveDocument[]
): Promise<ArchiveDocument[]> {
  if (rows.length === 0) return rows;

  const supabase = await createClient();
  const ids = [
    ...new Set(
      rows.map((row) => row.uploaded_by).filter((id): id is string => Boolean(id))
    ),
  ];

  if (ids.length === 0) return rows;

  const { data } = await supabase
    .from("active_member_directory")
    .select("id, ic_name, username")
    .in("id", ids);

  const directory = new Map(
    (
      (data ?? []) as { id: string; ic_name: string; username: string }[]
    ).map((row) => [row.id, row.ic_name || row.username])
  );

  return rows.map((row) => ({
    ...row,
    uploader_name: row.uploaded_by
      ? (directory.get(row.uploaded_by) ?? null)
      : null,
  }));
}

export async function listArchiveDocuments(options?: {
  category?: ArchiveCategory | "all";
  search?: string;
  limit?: number;
}): Promise<ArchiveListResult> {
  const supabase = await createClient();

  let query = supabase
    .from("archive_documents")
    .select(COLUMNS)
    .order("created_at", { ascending: false })
    .limit(options?.limit ?? 100);

  if (options?.category && options.category !== "all") {
    query = query.eq("category", options.category);
  }

  const search = sanitizeSearch(options?.search ?? "");
  if (search) {
    query = query.or(
      `title.ilike.%${search}%,description.ilike.%${search}%,file_name.ilike.%${search}%`
    );
  }

  const { data, error } = await query;

  if (error) {
    const missing =
      error.code === "PGRST205" ||
      error.code === "42P01" ||
      /could not find the table/i.test(error.message);

    return {
      items: [],
      needsSetup: missing,
      error: missing
        ? "Modul arsip belum aktif di database. Jalankan supabase/apply_all.sql di SQL Editor Supabase, lalu muat ulang halaman ini."
        : "Arsip tidak dapat dimuat. Coba muat ulang halaman.",
    };
  }

  const rows = (data ?? []) as ArchiveDocument[];

  return {
    items: await withSignedUrls(await attachUploaders(rows)),
  };
}

/** Menghapus berkas di storage setelah metadatanya dihapus lewat RPC. */
export async function removeArchiveFile(path: string): Promise<void> {
  const supabase = await createClient();
  await supabase.storage.from(ARCHIVE_BUCKET).remove([path]);
}
