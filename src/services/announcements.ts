import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { Announcement } from "@/types";

export interface AnnouncementListResult {
  items: Announcement[];
  error?: string;
  /** True bila tabel belum ada (migrasi 0023 belum dijalankan). */
  needsSetup?: boolean;
}

const COLUMNS =
  "id, title, body, is_pinned, is_popup, published_at, created_by, updated_by, created_at, updated_at";

/** Dipakai bila migrasi 0052 (popup pengumuman) belum dijalankan. */
const COLUMNS_LEGACY = COLUMNS.replace("is_popup, ", "");

function isMissingPopupColumn(error: { code?: string; message?: string }): boolean {
  if (error.code === "42703") return true;
  return /is_popup/i.test(error.message ?? "");
}

function sanitizeSearch(value: string) {
  return value.replace(/[%,()"'\\]/g, "").trim();
}

function normalizeAnnouncement(row: Record<string, unknown>): Announcement {
  return {
    ...(row as unknown as Announcement),
    is_pinned: Boolean(row.is_pinned),
    is_popup: Boolean(row.is_popup),
  };
}

async function attachAuthors(rows: Announcement[]): Promise<Announcement[]> {
  if (rows.length === 0) return rows;

  const supabase = await createClient();
  const ids = [
    ...new Set(
      rows
        .map((row) => row.created_by)
        .filter((id): id is string => Boolean(id))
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
    author_name: row.created_by ? (directory.get(row.created_by) ?? null) : null,
  }));
}

export async function listAnnouncements(options?: {
  search?: string;
  limit?: number;
}): Promise<AnnouncementListResult> {
  const supabase = await createClient();
  const search = sanitizeSearch(options?.search ?? "");

  const build = (columns: string) => {
    let query = supabase
      .from("announcements")
      .select(columns)
      .order("is_pinned", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(options?.limit ?? 50);

    if (search) {
      query = query.or(`title.ilike.%${search}%,body.ilike.%${search}%`);
    }

    return query;
  };

  let result = await build(COLUMNS);

  // Kolom is_popup baru ada sejak migrasi 0052.
  if (result.error && isMissingPopupColumn(result.error)) {
    result = await build(COLUMNS_LEGACY);
  }

  const { data, error } = result;

  if (error) {
    const missing =
      error.code === "PGRST205" ||
      error.code === "42P01" ||
      /could not find the table/i.test(error.message);

    return {
      items: [],
      needsSetup: missing,
      error: missing
        ? "Modul pengumuman belum aktif di database. Jalankan supabase/apply_all.sql di SQL Editor Supabase, lalu muat ulang halaman ini."
        : "Pengumuman tidak dapat dimuat. Coba muat ulang halaman.",
    };
  }

  return {
    items: await attachAuthors(
      ((data ?? []) as unknown as Record<string, unknown>[]).map(
        normalizeAnnouncement
      )
    ),
  };
}

/**
 * Pengumuman yang ditandai popup, terbaru lebih dulu.
 * Sebelum migrasi 0052 dijalankan, daftar kosong (tidak ada popup).
 */
export async function listPopupAnnouncements(limit = 6): Promise<Announcement[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("announcements")
    .select(COLUMNS)
    .eq("is_popup", true)
    .order("is_pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(limit);

  if (error) return [];

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeAnnouncement
  );

  return attachAuthors(rows);
}

/** Dipakai widget dashboard: pengumuman tersemat lebih dulu, lalu terbaru. */
export async function getLatestAnnouncements(
  limit = 3
): Promise<Announcement[]> {
  const { items } = await listAnnouncements({ limit });
  return items;
}

export async function countAnnouncements(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("announcements")
    .select("id", { count: "exact", head: true });

  return count ?? 0;
}
