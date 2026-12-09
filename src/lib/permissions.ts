import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { CurrentUser, PermissionCode, Profile, Rank } from "@/types";

type PermissionJoin = {
  permissions: { code: string } | { code: string }[] | null;
};

type AuthPresence = "none" | "session" | "error";

const getAuthPresence = cache(async (): Promise<AuthPresence> => {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      return error.name === "AuthSessionMissingError" ? "none" : "error";
    }

    return user ? "session" : "none";
  } catch {
    return "error";
  }
});

export const getCurrentUserWithPermissions = cache(
  async (): Promise<CurrentUser | null> => {
    try {
      const supabase = await createClient();

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) return null;

      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select(
          "id, ic_name, username, discord_id, status, rank_id, rejection_reason, approved_by, approved_at, created_at, updated_at, rank:ranks(id, name)"
        )
        .eq("id", user.id)
        .maybeSingle();

      if (profileError || !profileData) {
        console.error("Gagal membaca profil pengguna:", profileError?.message);
        return null;
      }

      const rawProfile = profileData as unknown as Omit<Profile, "rank"> & {
        rank:
          | { id: string; name: string }
          | { id: string; name: string }[]
          | null;
      };
      const profile: Profile = {
        ...rawProfile,
        rank: Array.isArray(rawProfile.rank)
          ? rawProfile.rank[0] ?? null
          : rawProfile.rank,
      };
      const isOyabun =
        profile.rank?.name === "Oyabun" && profile.status === "active";

      let permissions: PermissionCode[] = [];

      if (profile.status === "active") {
        const { data: permissionRows, error: permissionError } = isOyabun
          ? await supabase.from("permissions").select("code")
          : profile.rank_id
            ? await supabase
                .from("rank_permissions")
                .select("permissions(code)")
                .eq("rank_id", profile.rank_id)
            : { data: [], error: null };

        if (permissionError) {
          console.error(
            "Gagal membaca permission pengguna:",
            permissionError.message
          );
        } else if (isOyabun) {
          permissions = ((permissionRows ?? []) as { code: string }[]).map(
            (row) => row.code as PermissionCode
          );
        } else {
          permissions = ((permissionRows ?? []) as PermissionJoin[]).flatMap(
            (row) => {
              if (!row.permissions) return [];
              const entries = Array.isArray(row.permissions)
                ? row.permissions
                : [row.permissions];
              return entries.map((entry) => entry.code as PermissionCode);
            }
          );
        }
      }

      return {
        user: { id: user.id, email: user.email ?? null },
        profile,
        permissions,
        isOyabun,
      };
    } catch (error) {
      console.error("Gagal memverifikasi sesi pengguna:", error);
      return null;
    }
  }
);

export async function requireActiveMember(): Promise<CurrentUser> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    const presence = await getAuthPresence();
    if (presence === "none") {
      redirect("/login");
    }
    redirect("/auth-error?alasan=sesi");
  }

  if (current.profile.status !== "active") {
    redirect("/pending");
  }

  return current;
}

export async function requirePermission(
  code: PermissionCode
): Promise<CurrentUser> {
  const current = await requireActiveMember();

  if (current.isOyabun || current.permissions.includes(code)) {
    return current;
  }

  redirect(`/no-access?izin=${encodeURIComponent(code)}`);
}

export async function requireAnyPermission(
  codes: PermissionCode[]
): Promise<CurrentUser> {
  const current = await requireActiveMember();

  if (
    current.isOyabun ||
    codes.some((code) => current.permissions.includes(code))
  ) {
    return current;
  }

  redirect(`/no-access?izin=${encodeURIComponent(codes.join(","))}`);
}

export async function requireOyabun(): Promise<CurrentUser> {
  const current = await requireActiveMember();

  if (!current.isOyabun) {
    redirect("/no-access?izin=oyabun");
  }

  return current;
}

export async function getAssignableRanks(): Promise<Pick<Rank, "id" | "name">[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ranks")
    .select("id, name")
    .order("name", { ascending: true });

  if (error) {
    console.error("Gagal membaca daftar jabatan:", error.message);
    return [];
  }

  return (data ?? []) as Pick<Rank, "id" | "name">[];
}