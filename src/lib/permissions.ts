import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isMissingSessionError } from "@/lib/supabase/session-error";
import { needsMfaChallenge } from "@/lib/mfa";
import type { CurrentUser, PermissionCode, Profile, Rank } from "@/types";

type AuthPresence = "none" | "session" | "error";

const getAuthPresence = cache(async (): Promise<AuthPresence> => {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error) {
      return isMissingSessionError(error) ? "none" : "error";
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

      /**
       * Profil, jabatan, dan izin diambil dalam SATU permintaan.
       *
       * Sebelumnya izin diambil lewat query kedua (dan query ketiga untuk
       * Oyabun). Tiap permintaan ke database menempuh perjalanan jaringan
       * penuh, jadi menggabungkannya memangkas satu perjalanan pada setiap
       * halaman yang dibuka.
       */
      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select(
          "id, ic_name, username, discord_id, status, rank_id, rejection_reason, approved_by, approved_at, created_at, updated_at, rank:ranks(id, name, rank_permissions(permissions(code)))"
        )
        .eq("id", user.id)
        .maybeSingle();

      if (profileError || !profileData) {
        console.error("Gagal membaca profil pengguna:", profileError?.message);
        return null;
      }

      /**
       * Lapis kedua setelah proxy: akun dengan 2FA yang sesinya masih aal1
       * tidak dianggap masuk, sehingga server action/API tidak bisa dipakai
       * sebelum kode 6 digit diverifikasi.
       */
      const { data: assurance, error: assuranceError } =
        await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) {
        console.error("Gagal memeriksa level 2FA:", assuranceError.message);
        return null;
      }
      if (needsMfaChallenge(assurance)) return null;

      type RankPermissionJoin = {
        permissions: { code: string } | { code: string }[] | null;
      };

      const rawProfile = profileData as unknown as Omit<Profile, "rank"> & {
        rank:
          | {
              id: string;
              name: string;
              rank_permissions?: RankPermissionJoin[] | null;
            }
          | {
              id: string;
              name: string;
              rank_permissions?: RankPermissionJoin[] | null;
            }[]
          | null;
      };

      const rawRank = Array.isArray(rawProfile.rank)
        ? rawProfile.rank[0] ?? null
        : rawProfile.rank;

      const profile: Profile = {
        ...rawProfile,
        rank: rawRank ? { id: rawRank.id, name: rawRank.name } : null,
      };

      const isOyabun =
        profile.rank?.name === "Oyabun" && profile.status === "active";

      let permissions: PermissionCode[] = [];

      if (profile.status === "active") {
        const rankPermissionRows = rawRank?.rank_permissions ?? [];
        permissions = rankPermissionRows.flatMap((row) => {
          if (!row.permissions) return [];
          const entries = Array.isArray(row.permissions)
            ? row.permissions
            : [row.permissions];
          return entries.map((entry) => entry.code as PermissionCode);
        });

        // Jaring pengaman: Oyabun semestinya memegang seluruh izin lewat
        // `rank_permissions`. Bila barisnya kosong karena sebab lain,
        // ambil daftar izin penuh sekali agar akses tidak hilang.
        if (isOyabun && permissions.length === 0) {
          const { data: allPermissions } = await supabase
            .from("permissions")
            .select("code");
          permissions = ((allPermissions ?? []) as { code: string }[]).map(
            (row) => row.code as PermissionCode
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