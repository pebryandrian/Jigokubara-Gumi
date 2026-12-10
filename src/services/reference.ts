import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface RankPermissionRow {
  rank: string;
  /** true bila rank memiliki izin tersebut. */
  codes: Set<string>;
}

export interface ReferenceData {
  ranks: string[];
  permissions: { code: string; description: string | null }[];
  matrix: RankPermissionRow[];
  error?: string;
}

/**
 * Matriks jabatan × izin untuk halaman Master Data.
 * Ranks/permissions/rank_permissions boleh dibaca semua anggota login,
 * tetapi halaman ini hanya dibuka Oyabun.
 */
export async function getReferenceData(): Promise<ReferenceData> {
  const supabase = await createClient();

  const [ranksResult, permissionsResult, mappingResult] = await Promise.all([
    supabase.from("ranks").select("id, name").order("name"),
    supabase
      .from("permissions")
      .select("id, code, description")
      .order("code"),
    supabase.from("rank_permissions").select("rank_id, permission_id"),
  ]);

  if (ranksResult.error || permissionsResult.error || mappingResult.error) {
    return {
      ranks: [],
      permissions: [],
      matrix: [],
      error: "Referensi jabatan dan izin tidak dapat dimuat.",
    };
  }

  const ranks = (ranksResult.data ?? []) as { id: string; name: string }[];
  const permissions = (permissionsResult.data ?? []) as {
    id: string;
    code: string;
    description: string | null;
  }[];
  const mappings = (mappingResult.data ?? []) as {
    rank_id: string;
    permission_id: string;
  }[];

  const permissionCodeById = new Map(
    permissions.map((permission) => [permission.id, permission.code])
  );

  const matrix = ranks.map((rank) => ({
    rank: rank.name,
    codes: new Set(
      mappings
        .filter((row) => row.rank_id === rank.id)
        .map((row) => permissionCodeById.get(row.permission_id))
        .filter((code): code is string => Boolean(code))
    ),
  }));

  return {
    ranks: ranks.map((rank) => rank.name),
    permissions: permissions.map((permission) => ({
      code: permission.code,
      description: permission.description,
    })),
    matrix,
  };
}
