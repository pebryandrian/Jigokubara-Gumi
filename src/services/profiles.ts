import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { MemberStatus, Profile } from "@/types";

export interface ProfileListResult {
  items: Profile[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

const PROFILE_COLUMNS =
  "id, ic_name, username, discord_id, status, rank_id, rejection_reason, approved_by, approved_at, created_at, updated_at, rank:ranks(id, name)";

function sanitizeSearch(value: string) {
  return value.replace(/[%,()"'\\]/g, "").trim();
}

export async function listProfiles(options: {
  status?: MemberStatus | "all";
  search?: string;
  page?: number;
  perPage?: number;
  oldestFirst?: boolean;
}): Promise<ProfileListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 10;
  const from = (page - 1) * perPage;
  const status = options.status ?? "active";
  const search = sanitizeSearch(options.search ?? "");

  let query = supabase
    .from("profiles")
    .select(PROFILE_COLUMNS, { count: "exact" });

  if (status !== "all") {
    query = query.eq("status", status);
  }

  if (search) {
    query = query.or(
      `ic_name.ilike.%${search}%,username.ilike.%${search}%`
    );
  }

  query = query
    .order("created_at", { ascending: options.oldestFirst ?? false })
    .range(from, from + perPage - 1);

  const { data, count, error } = await query;

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Daftar anggota tidak dapat dimuat. Periksa koneksi database.",
    };
  }

  const rawItems = (data ?? []) as unknown as (Omit<Profile, "rank"> & {
    rank:
      | { id: string; name: string }
      | { id: string; name: string }[]
      | null;
  })[];

  const items: Profile[] = rawItems.map((item) => ({
    ...item,
    rank: Array.isArray(item.rank) ? item.rank[0] ?? null : item.rank,
  }));

  return {
    items,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

export async function listActiveDirectory(options: {
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<ProfileListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 10;
  const from = (page - 1) * perPage;
  const search = sanitizeSearch(options.search ?? "");

  let query = supabase
    .from("active_member_directory")
    .select(
      "id, ic_name, username, status, rank_id, created_at, rank_name",
      { count: "exact" }
    );

  if (search) {
    query = query.or(
      `ic_name.ilike.%${search}%,username.ilike.%${search}%`
    );
  }

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(from, from + perPage - 1);

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Direktori anggota tidak dapat dimuat.",
    };
  }

  const rows = (data ?? []) as unknown as {
    id: string;
    ic_name: string;
    username: string;
    status: MemberStatus;
    rank_id: string | null;
    created_at: string;
    rank_name: string | null;
  }[];

  const items: Profile[] = rows.map((row) => ({
    id: row.id,
    ic_name: row.ic_name,
    username: row.username,
    discord_id: null,
    status: row.status,
    rank_id: row.rank_id,
    rejection_reason: null,
    approved_by: null,
    approved_at: null,
    created_at: row.created_at,
    updated_at: row.created_at,
    rank:
      row.rank_id && row.rank_name
        ? { id: row.rank_id, name: row.rank_name }
        : null,
  }));

  return {
    items,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

export async function countProfilesByStatus(status: MemberStatus) {
  const supabase = await createClient();
  const table =
    status === "active" ? "active_member_directory" : "profiles";
  let query = supabase
    .from(table)
    .select("id", { count: "exact", head: true });

  if (status !== "active") {
    query = query.eq("status", status);
  }

  const { count, error } = await query;

  if (error) return 0;
  return count ?? 0;
}