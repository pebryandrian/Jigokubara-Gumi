"use server";

import { NAVIGATION, canAccessNavItem } from "@/constants/navigation";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  isSearchableQuery,
  normalizeSearchQuery,
  searchHref,
} from "@/lib/search";
import { createClient } from "@/lib/supabase/server";

export type GlobalSearchGroupKey =
  | "pages"
  | "members"
  | "items"
  | "announcements"
  | "archives";

export interface GlobalSearchItem {
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
}

export interface GlobalSearchGroup {
  key: GlobalSearchGroupKey;
  label: string;
  items: GlobalSearchItem[];
}

export interface GlobalSearchResponse {
  query: string;
  groups: GlobalSearchGroup[];
  error?: string;
}

const MAX_PAGES = 6;
const MAX_RESULTS = 5;

const EXTRA_PAGES = [{ href: "/profil", label: "Profil Saya", group: "Akun" }];

interface MemberRow {
  id: string;
  ic_name: string | null;
  username: string;
  rank_name: string | null;
}

interface ItemRow {
  id: string;
  name: string;
  subcategory: string | null;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string | null;
}

interface ArchiveRow {
  id: string;
  title: string;
  description: string | null;
}

function truncate(value: string | null | undefined, max: number): string {
  const clean = (value ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

/**
 * Pencarian global (Ctrl+K): halaman yang boleh diakses, anggota aktif,
 * barang, pengumuman, dan arsip. Setiap kelompok dibatasi jumlahnya dan
 * kegagalan satu kelompok tidak menggagalkan kelompok lain.
 */
export async function globalSearchAction(input: {
  query: string;
}): Promise<GlobalSearchResponse> {
  const term = normalizeSearchQuery(input?.query ?? "");

  if (!isSearchableQuery(term)) {
    return { query: term, groups: [] };
  }

  const current = await getCurrentUserWithPermissions();
  if (!current || current.profile.status !== "active") {
    return { query: term, groups: [], error: "Sesi tidak valid. Silakan masuk ulang." };
  }

  const limit = checkRateLimit(`global-search:${current.user.id}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!limit.allowed) {
    return {
      query: term,
      groups: [],
      error: "Terlalu banyak pencarian. Coba lagi sebentar lagi.",
    };
  }

  const lower = term.toLowerCase();
  const canManageMembers =
    current.isOyabun || current.permissions.includes("members.manage");
  const canManageArchives =
    current.isOyabun || current.permissions.includes("archives.manage");

  // 1. Halaman/menu yang boleh diakses pengguna ini.
  const pageItems: GlobalSearchItem[] = [];
  for (const group of NAVIGATION) {
    for (const item of group.items) {
      if (!canAccessNavItem(item, current.permissions, current.isOyabun)) {
        continue;
      }
      if (
        item.label.toLowerCase().includes(lower) ||
        group.label.toLowerCase().includes(lower)
      ) {
        pageItems.push({
          id: `page:${item.href}`,
          title: item.label,
          subtitle: group.label,
          href: item.href,
        });
      }
    }
  }
  for (const extra of EXTRA_PAGES) {
    if (
      extra.label.toLowerCase().includes(lower) ||
      extra.group.toLowerCase().includes(lower)
    ) {
      pageItems.push({
        id: `page:${extra.href}`,
        title: extra.label,
        subtitle: extra.group,
        href: extra.href,
      });
    }
  }
  pageItems.sort((a, b) => {
    const aStart = a.title.toLowerCase().startsWith(lower) ? 0 : 1;
    const bStart = b.title.toLowerCase().startsWith(lower) ? 0 : 1;
    return aStart - bStart || a.title.localeCompare(b.title, "id");
  });

  const supabase = await createClient();

  const membersPromise = canManageMembers
    ? supabase
        .from("active_member_directory")
        .select("id, ic_name, username, rank_name")
        .or(`ic_name.ilike.%${term}%,username.ilike.%${term}%`)
        .order("ic_name", { ascending: true })
        .limit(MAX_RESULTS)
    : Promise.resolve(null);

  const itemsPromise = supabase
    .from("item_stock")
    .select("id, name, subcategory")
    .eq("is_active", true)
    .eq("is_bundle", false)
    .ilike("name", `%${term}%`)
    .order("name", { ascending: true })
    .limit(MAX_RESULTS);

  const announcementsPromise = supabase
    .from("announcements")
    .select("id, title, body")
    .or(`title.ilike.%${term}%,body.ilike.%${term}%`)
    .order("published_at", { ascending: false })
    .limit(4);

  const archivesPromise = canManageArchives
    ? supabase
        .from("archive_documents")
        .select("id, title, description")
        .or(`title.ilike.%${term}%,description.ilike.%${term}%`)
        .order("created_at", { ascending: false })
        .limit(4)
    : Promise.resolve(null);

  const [membersRes, itemsRes, announcementsRes, archivesRes] =
    await Promise.all([
      membersPromise,
      itemsPromise,
      announcementsPromise,
      archivesPromise,
    ]);

  const groups: GlobalSearchGroup[] = [];

  if (pageItems.length > 0) {
    groups.push({
      key: "pages",
      label: "Halaman",
      items: pageItems.slice(0, MAX_PAGES),
    });
  }

  if (membersRes) {
    if (membersRes.error) {
      console.error("Pencarian anggota gagal:", membersRes.error.message);
    } else {
      const rows = (membersRes.data ?? []) as unknown as MemberRow[];
      const items = rows.map((row) => {
        const username = row.username ?? "";
        return {
          id: `member:${row.id}`,
          title: row.ic_name || username || "Anggota",
          subtitle: [
            username ? `@${username}` : null,
            row.rank_name,
          ]
            .filter(Boolean)
            .join(" · "),
          href: `/organization?tab=members&status=all&q=${encodeURIComponent(
            username
          )}`,
        };
      });
      if (items.length > 0) {
        groups.push({ key: "members", label: "Anggota", items });
      }
    }
  }

  if (itemsRes.error) {
    console.error("Pencarian barang gagal:", itemsRes.error.message);
  } else {
    const rows = (itemsRes.data ?? []) as unknown as ItemRow[];
    const items = rows.map((row) => ({
      id: `item:${row.id}`,
      title: row.name,
      subtitle: row.subcategory ? `Barang · ${row.subcategory}` : "Barang",
      href: searchHref("/brankas", row.name),
    }));
    if (items.length > 0) {
      groups.push({ key: "items", label: "Barang", items });
    }
  }

  if (announcementsRes.error) {
    console.error(
      "Pencarian pengumuman gagal:",
      announcementsRes.error.message
    );
  } else {
    const rows = (announcementsRes.data ?? []) as unknown as AnnouncementRow[];
    const items = rows.map((row) => ({
      id: `announcement:${row.id}`,
      title: row.title,
      subtitle: truncate(row.body, 90) || "Pengumuman",
      href: searchHref("/announcements", term),
    }));
    if (items.length > 0) {
      groups.push({ key: "announcements", label: "Pengumuman", items });
    }
  }

  if (archivesRes) {
    if (archivesRes.error) {
      console.error("Pencarian arsip gagal:", archivesRes.error.message);
    } else {
      const rows = (archivesRes.data ?? []) as unknown as ArchiveRow[];
      const items = rows.map((row) => ({
        id: `archive:${row.id}`,
        title: row.title,
        subtitle: truncate(row.description, 90) || "Dokumen arsip",
        href: searchHref("/archives", term),
      }));
      if (items.length > 0) {
        groups.push({ key: "archives", label: "Arsip", items });
      }
    }
  }

  return { query: term, groups };
}
