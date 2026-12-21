import "server-only";

import { createClient } from "@/lib/supabase/server";

export type NotificationKind = "order" | "crafting" | "deposit" | "business";
export type NotificationTone = "approved" | "rejected" | "neutral";

export interface MemberNotification {
  /** Unik per jenis + id data, mis. "order:<uuid>". */
  id: string;
  kind: NotificationKind;
  tone: NotificationTone;
  title: string;
  body: string;
  /** Waktu keputusan (ISO 8601). */
  at: string;
  /** Tautan ke riwayat terkait. */
  href: string;
  unread: boolean;
}

export interface MemberNotificationResult {
  items: MemberNotification[];
  unread: number;
  /** Kolom notifications_seen_at belum ada (migrasi 0053 belum jalan). */
  needsSetup?: boolean;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRupiah(value: number): string {
  return `$KK${Math.round(value).toLocaleString("id-ID")}`;
}

function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

function isMissingSeenColumn(error: { code?: string; message?: string }): boolean {
  return (
    error?.code === "42703" ||
    /notifications_seen_at/i.test(error?.message ?? "")
  );
}

type RawRow = Record<string, unknown>;

/**
 * Pemberitahuan anggota: keputusan peninjau atas pengajuan miliknya sendiri
 * (withdraw, crafting, setoran wajib, bisnis). Tidak memerlukan tabel baru;
 * daftar dibentuk dari riwayat yang sudah ada lalu dibandingkan dengan
 * `profiles.notifications_seen_at`.
 */
export async function listMyNotifications(
  limit = 25
): Promise<MemberNotificationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { items: [], unread: 0 };

  const [profileRes, ordersRes, craftingRes, depositsRes, businessRes] =
    await Promise.all([
      supabase
        .from("profiles")
        .select("notifications_seen_at")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("orders")
        .select(
          "id, status, total_bersih, total_kotor, decided_at, completed_at"
        )
        .eq("user_id", user.id)
        .in("status", ["disetujui", "ditolak", "selesai", "dibatalkan"])
        .order("decided_at", { ascending: false })
        .limit(15),
      supabase
        .from("crafting_requests")
        .select(
          "id, recipe_name, output_item_name, actual_output_quantity, status, decided_at"
        )
        .eq("user_id", user.id)
        .in("status", ["disetujui", "ditolak"])
        .order("decided_at", { ascending: false })
        .limit(15),
      supabase
        .from("deposits")
        .select(
          "id, quantity, value, status, verified_at, items(name)"
        )
        .eq("user_id", user.id)
        .in("status", ["diverifikasi", "ditolak"])
        .order("verified_at", { ascending: false })
        .limit(15),
      supabase
        .from("business_deals")
        .select("id, partner_name, status, decided_at")
        .eq("user_id", user.id)
        .in("status", ["disetujui", "ditolak"])
        .order("decided_at", { ascending: false })
        .limit(10),
    ]);

  const needsSetup = isMissingSeenColumn(profileRes.error ?? {});
  const seenAtRaw = needsSetup
    ? null
    : (profileRes.data as { notifications_seen_at?: string | null } | null)
        ?.notifications_seen_at ?? null;
  const seenAt = seenAtRaw ? new Date(seenAtRaw).getTime() : 0;

  const items: MemberNotification[] = [];

  for (const row of ((ordersRes.data ?? []) as RawRow[])) {
    const status = String(row.status);
    const at = String(row.completed_at ?? row.decided_at ?? "");
    if (!at) continue;

    const approved = status === "disetujui" || status === "selesai";
    const totals: string[] = [];
    if (toNumber(row.total_bersih) > 0) {
      totals.push(`${formatRupiah(toNumber(row.total_bersih))} (Uang Putih)`);
    }
    if (toNumber(row.total_kotor) > 0) {
      totals.push(`${formatRupiah(toNumber(row.total_kotor))} (Uang Merah)`);
    }
    const total = totals.length > 0 ? totals.join(" + ") : formatRupiah(0);

    items.push({
      id: `order:${String(row.id)}`,
      kind: "order",
      tone: approved ? "approved" : "rejected",
      title:
        status === "ditolak"
          ? `Withdraw #${shortId(String(row.id))} ditolak`
          : status === "dibatalkan"
            ? `Withdraw #${shortId(String(row.id))} dibatalkan`
            : status === "selesai"
              ? `Withdraw #${shortId(String(row.id))} selesai`
              : `Withdraw #${shortId(String(row.id))} disetujui`,
      body:
        approved
          ? `Nilai ${total}. Barang bisa diambil di brankas.`
          : "Pengajuan withdraw tidak diproses.",
      at,
      href: "/order?tab=riwayat",
      unread: new Date(at).getTime() > seenAt,
    });
  }

  for (const row of ((craftingRes.data ?? []) as RawRow[])) {
    const at = String(row.decided_at ?? "");
    if (!at) continue;
    const approved = String(row.status) === "disetujui";
    const actual = toNumber(row.actual_output_quantity);

    items.push({
      id: `crafting:${String(row.id)}`,
      kind: "crafting",
      tone: approved ? "approved" : "rejected",
      title: approved
        ? "Laporan crafting disetujui"
        : "Laporan crafting ditolak",
      body: approved
        ? `${String(row.recipe_name)}: ${
            actual === 0 ? "semua gagal" : `${actual} pcs ${String(row.output_item_name)} masuk stok`
          }.`
        : `Laporan ${String(row.recipe_name)} tidak disetujui.`,
      at,
      href: "/crafting?tab=riwayat",
      unread: new Date(at).getTime() > seenAt,
    });
  }

  for (const row of ((depositsRes.data ?? []) as RawRow[])) {
    const at = String(row.verified_at ?? "");
    if (!at) continue;
    const approved = String(row.status) === "diverifikasi";
    const itemJoin = row.items as { name?: string } | { name?: string }[] | null;
    const itemName = Array.isArray(itemJoin)
      ? (itemJoin[0]?.name ?? "Barang")
      : (itemJoin?.name ?? "Barang");

    items.push({
      id: `deposit:${String(row.id)}`,
      kind: "deposit",
      tone: approved ? "approved" : "rejected",
      title: approved
        ? `Setoran ${itemName} diverifikasi`
        : `Setoran ${itemName} ditolak`,
      body: approved
        ? `${toNumber(row.quantity)} pcs senilai ${formatRupiah(toNumber(row.value))}.`
        : "Setoran tidak diverifikasi peninjau.",
      at,
      href: "/deposits",
      unread: new Date(at).getTime() > seenAt,
    });
  }

  for (const row of ((businessRes.data ?? []) as RawRow[])) {
    const at = String(row.decided_at ?? "");
    if (!at) continue;
    const approved = String(row.status) === "disetujui";

    items.push({
      id: `business:${String(row.id)}`,
      kind: "business",
      tone: approved ? "approved" : "rejected",
      title: approved
        ? "Transaksi bisnis disetujui"
        : "Transaksi bisnis ditolak",
      body: `Mitra: ${String(row.partner_name)}.`,
      at,
      href: "/bisnis",
      unread: new Date(at).getTime() > seenAt,
    });
  }

  items.sort(
    (a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()
  );

  const sliced = items.slice(0, limit);

  // Sebelum migrasi 0053, penanda baca belum ada: badge dimatikan agar
  // tidak muncul angka yang tidak bisa dihapus.
  const unread = needsSetup
    ? 0
    : items.filter((item) => item.unread).length;

  return {
    items: sliced,
    unread,
    needsSetup: needsSetup || undefined,
  };
}

/** Jumlah pemberitahuan belum dibaca; dipakai badge sidebar. */
export async function countUnreadNotifications(): Promise<number> {
  const result = await listMyNotifications(25);
  return result.unread;
}
