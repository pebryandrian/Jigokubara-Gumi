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
  "id, title, body, is_pinned, published_at, created_by, updated_by, created_at, updated_at";

function sanitizeSearch(value: string) {
  return value.replace(/[%,()"'\\]/g, "").trim();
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

  let query = supabase
    .from("announcements")
    .select(COLUMNS)
    .order("is_pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(options?.limit ?? 50);

  const search = sanitizeSearch(options?.search ?? "");
  if (search) {
    query = query.or(`title.ilike.%${search}%,body.ilike.%${search}%`);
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
        ? "Modul pengumuman belum aktif di database. Jalankan supabase/apply_all.sql di SQL Editor Supabase, lalu muat ulang halaman ini."
        : "Pengumuman tidak dapat dimuat. Coba muat ulang halaman.",
    };
  }

  return { items: await attachAuthors((data ?? []) as Announcement[]) };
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
