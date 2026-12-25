import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { formatCurrency } from "@/lib/currency";
import { getSiteUrl } from "@/lib/env";
import { formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { ITEM_UNIT_LABELS, type ItemUnit } from "@/types";
import {
  isDiscordNotificationConfigured,
  queueDiscordEvent,
} from "@/lib/discord";
import type { DiscordEventPayload } from "@/lib/discord-format";

/**
 * Kabar kejadian untuk channel Discord: keputusan pengajuan, pendapatan
 * dibayar, pengumuman baru, dan pendaftar baru.
 *
 * Detail dibaca ulang lewat klien service role (hanya server) karena
 * peninjau non-Oyabun tidak selalu boleh membaca profil anggota lain.
 * Semua fungsi di sini tidak pernah melempar galat: kegagalan hanya
 * dicatat di log agar aksi utama tetap sukses.
 */

interface Actor {
  name: string;
  username: string;
  rank?: string | null;
}

interface ProfileJoin {
  ic_name: string | null;
  username: string | null;
  rank: { name: string } | { name: string }[] | null;
}

function toActor(
  profile: ProfileJoin | ProfileJoin[] | null | undefined
): Actor | undefined {
  const row = Array.isArray(profile) ? profile[0] : profile;
  if (!row) return undefined;
  const rank = Array.isArray(row.rank) ? row.rank[0] : row.rank;
  const username = row.username ?? "anggota";
  return {
    name: row.ic_name || username,
    username,
    rank: rank?.name ?? null,
  };
}

function itemName(items: { name: string } | { name: string }[] | null): string {
  const row = Array.isArray(items) ? items[0] : items;
  return row?.name ?? "Barang";
}

function unitLabel(unit: ItemUnit | null | undefined): string {
  return ITEM_UNIT_LABELS[unit ?? "pcs"] ?? "Pcs";
}

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function formatSide(
  items: { item_name: string; quantity: number; unit: ItemUnit }[]
): string {
  return items
    .map(
      (item) =>
        `${item.item_name} × ${formatNumber(item.quantity)} ${unitLabel(item.unit)}`
    )
    .join(", ");
}

export async function notifyOrderDecision(
  orderId: string,
  approve: boolean,
  reason?: string | null
): Promise<void> {
  if (!isDiscordNotificationConfigured()) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("orders")
      .select(
        "total_bersih, total_kotor, rejection_reason, order_items(item_name, quantity, unit), profile:profiles!orders_user_id_fkey(ic_name, username, rank:ranks(name))"
      )
      .eq("id", orderId)
      .maybeSingle();

    const row = data as {
      total_bersih: number | string | null;
      total_kotor: number | string | null;
      rejection_reason: string | null;
      order_items:
        | { item_name: string; quantity: number; unit: ItemUnit }[]
        | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    } | null;

    const lines = (row?.order_items ?? []).map(
      (item) =>
        `${item.item_name} × ${formatNumber(item.quantity)} ${unitLabel(item.unit)}`
    );

    const fields: { name: string; value: string }[] = [];
    const bersih = Number(row?.total_bersih ?? 0);
    const kotor = Number(row?.total_kotor ?? 0);
    if (bersih > 0) {
      fields.push({ name: "Uang Putih", value: formatCurrency(bersih) });
    }
    if (kotor > 0) {
      fields.push({ name: "Uang Merah", value: formatCurrency(kotor) });
    }
    const rejection = clean(reason) || clean(row?.rejection_reason);
    if (!approve && rejection) {
      fields.push({ name: "Alasan", value: rejection });
    }

    queueDiscordEvent({
      title: approve ? "Withdraw Disetujui" : "Withdraw Ditolak",
      tone: approve ? "approved" : "rejected",
      actor: toActor(row?.profile),
      lines,
      fields,
      url: `${getSiteUrl()}/orders`,
    });
  } catch (error) {
    console.error("Notifikasi Discord (keputusan withdraw) gagal:", error);
  }
}

export async function notifyOrderPaymentSettled(
  orderId: string
): Promise<void> {
  if (!isDiscordNotificationConfigured()) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("orders")
      .select(
        "payment_status, total_bersih, total_kotor, order_items(item_name, quantity, unit), profile:profiles!orders_user_id_fkey(ic_name, username, rank:ranks(name))"
      )
      .eq("id", orderId)
      .maybeSingle();

    const row = data as {
      payment_status: string;
      total_bersih: number | string | null;
      total_kotor: number | string | null;
      order_items:
        | { item_name: string; quantity: number; unit: ItemUnit }[]
        | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    } | null;

    if (!row || row.payment_status !== "lunas") return;

    const lines = (row.order_items ?? []).map(
      (item) =>
        `${item.item_name} × ${formatNumber(item.quantity)} ${unitLabel(item.unit)}`
    );

    const fields: { name: string; value: string }[] = [];
    const bersih = Number(row.total_bersih ?? 0);
    const kotor = Number(row.total_kotor ?? 0);
    if (bersih > 0) {
      fields.push({ name: "Uang Putih", value: formatCurrency(bersih) });
    }
    if (kotor > 0) {
      fields.push({ name: "Uang Merah", value: formatCurrency(kotor) });
    }
    if (fields.length === 0) {
      fields.push({ name: "Total", value: formatCurrency(0) });
    }

    queueDiscordEvent({
      title: "Pelunasan Withdraw",
      tone: "approved",
      actor: toActor(row.profile),
      lines,
      fields,
      note: "Pembayaran ditandai lunas dan pemasukan sudah masuk ke brankas.",
      url: `${getSiteUrl()}/orders`,
    });
  } catch (error) {
    console.error("Notifikasi Discord (pelunasan withdraw) gagal:", error);
  }
}

export async function notifyDepositDecision(
  depositIds: string[],
  approve: boolean,
  reason?: string | null
): Promise<void> {
  if (!isDiscordNotificationConfigured() || depositIds.length === 0) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("deposits")
      .select(
        "id, user_id, quantity, value, status, rejection_reason, items(name), profile:profiles!deposits_user_id_fkey(ic_name, username, rank:ranks(name))"
      )
      .in("id", depositIds);

    const rows = (data ?? []) as {
      id: string;
      user_id: string;
      quantity: number;
      value: number | string | null;
      status: string;
      rejection_reason: string | null;
      items: { name: string } | { name: string }[] | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    }[];

    // Satu pesan per anggota (verifikasi massal bisa memuat beberapa anggota).
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = groups.get(row.user_id) ?? [];
      list.push(row);
      groups.set(row.user_id, list);
    }

    const rejectionInput = clean(reason);
    let sent = 0;

    for (const groupRows of groups.values()) {
      if (sent >= 10) break;
      sent += 1;

      const first = groupRows[0];
      const lines = groupRows.map(
        (row) =>
          `${itemName(row.items)} × ${formatNumber(Number(row.quantity ?? 0))} ${STOCK_UNIT_LABEL}`
      );
      const total = groupRows.reduce(
        (sum, row) => sum + Number(row.value ?? 0),
        0
      );

      const fields: { name: string; value: string }[] = [
        { name: "Nilai", value: formatCurrency(total) },
      ];
      const rejection = rejectionInput || clean(first.rejection_reason);
      if (!approve && rejection) {
        fields.push({ name: "Alasan", value: rejection });
      }

      queueDiscordEvent({
        title: approve ? "Setoran Diverifikasi" : "Setoran Ditolak",
        tone: approve ? "approved" : "rejected",
        actor: toActor(first.profile),
        lines,
        fields,
        url: `${getSiteUrl()}/deposits`,
      });
    }
  } catch (error) {
    console.error("Notifikasi Discord (keputusan setoran) gagal:", error);
  }
}

export async function notifyCraftingDecision(
  requestId: string,
  approve: boolean,
  reason?: string | null
): Promise<void> {
  if (!isDiscordNotificationConfigured()) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("crafting_requests")
      .select(
        "recipe_name, output_item_name, output_unit, batches, actual_output_quantity, rejection_reason, profile:profiles!crafting_requests_user_id_fkey(ic_name, username, rank:ranks(name))"
      )
      .eq("id", requestId)
      .maybeSingle();

    const row = data as {
      recipe_name: string;
      output_item_name: string;
      output_unit: ItemUnit;
      batches: number;
      actual_output_quantity: number | null;
      rejection_reason: string | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    } | null;

    if (!row) return;

    const actual = Number(row.actual_output_quantity ?? 0);
    const fields: { name: string; value: string }[] = [];
    const rejection = clean(reason) || clean(row.rejection_reason);
    if (!approve && rejection) {
      fields.push({ name: "Alasan", value: rejection });
    }

    queueDiscordEvent({
      title: approve ? "Crafting Disetujui" : "Crafting Ditolak",
      tone: approve ? "approved" : "rejected",
      actor: toActor(row.profile),
      lines: [
        `Resep: ${row.recipe_name}`,
        `Hasil: ${row.output_item_name} × ${formatNumber(actual)} ${unitLabel(row.output_unit)}`,
        `Percobaan: ${formatNumber(Number(row.batches ?? 0))}×`,
      ],
      linesLabel: "Detail",
      fields,
      url: `${getSiteUrl()}/crafting`,
    });
  } catch (error) {
    console.error("Notifikasi Discord (keputusan crafting) gagal:", error);
  }
}

export async function notifyBusinessDecision(
  dealId: string,
  approve: boolean,
  reason?: string | null
): Promise<void> {
  if (!isDiscordNotificationConfigured()) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("business_deals")
      .select(
        "partner_name, money_direction, money_currency, money_amount, rejection_reason, business_deal_items(item_name, direction, quantity, unit), profile:profiles!business_deals_user_id_fkey(ic_name, username, rank:ranks(name))"
      )
      .eq("id", dealId)
      .maybeSingle();

    const row = data as {
      partner_name: string;
      money_direction: "keluar" | "masuk" | null;
      money_currency: "putih" | "merah" | null;
      money_amount: number | string | null;
      rejection_reason: string | null;
      business_deal_items:
        | {
            item_name: string;
            direction: "keluar" | "masuk";
            quantity: number;
            unit: ItemUnit;
          }[]
        | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    } | null;

    if (!row) return;

    const items = row.business_deal_items ?? [];
    const outItems = items.filter((item) => item.direction === "keluar");
    const inItems = items.filter((item) => item.direction === "masuk");

    const lines: string[] = [];
    if (outItems.length > 0) lines.push(`Keluar: ${formatSide(outItems)}`);
    if (inItems.length > 0) lines.push(`Masuk: ${formatSide(inItems)}`);

    const fields: { name: string; value: string }[] = [
      { name: "Mitra", value: row.partner_name },
    ];

    const moneyAmount = Number(row.money_amount ?? 0);
    if (moneyAmount > 0 && row.money_direction && row.money_currency) {
      const currencyLabel =
        row.money_currency === "merah" ? "Uang Merah" : "Uang Putih";
      fields.push({
        name: "Uang",
        value: `${row.money_direction === "keluar" ? "Keluar" : "Masuk"} · ${currencyLabel} ${formatCurrency(moneyAmount)}`,
      });
    }

    const rejection = clean(reason) || clean(row.rejection_reason);
    if (!approve && rejection) {
      fields.push({ name: "Alasan", value: rejection });
    }

    queueDiscordEvent({
      title: approve
        ? "Transaksi Bisnis Disetujui"
        : "Transaksi Bisnis Ditolak",
      tone: approve ? "approved" : "rejected",
      actor: toActor(row.profile),
      lines,
      fields,
      url: `${getSiteUrl()}/bisnis`,
    });
  } catch (error) {
    console.error("Notifikasi Discord (keputusan bisnis) gagal:", error);
  }
}

export async function notifyPayrollPaid(payrollId: string): Promise<void> {
  if (!isDiscordNotificationConfigured()) return;
  try {
    const admin = createAdminClient();
    const FULL_COLUMNS =
      "total_amount, deposit_count, note, debt_offset_putih, debt_offset_kotor, profile:profiles!payrolls_user_id_fkey(ic_name, username, rank:ranks(name))";
    const LEGACY_COLUMNS =
      "total_amount, deposit_count, note, profile:profiles!payrolls_user_id_fkey(ic_name, username, rank:ranks(name))";

    let result = await admin
      .from("payrolls")
      .select(FULL_COLUMNS)
      .eq("id", payrollId)
      .maybeSingle();

    if (
      result.error &&
      /debt_offset|does not exist/i.test(result.error.message ?? "")
    ) {
      result = await admin
        .from("payrolls")
        .select(LEGACY_COLUMNS)
        .eq("id", payrollId)
        .maybeSingle();
    }

    const row = result.data as {
      total_amount: number | string | null;
      deposit_count: number;
      debt_offset_putih?: number | string | null;
      debt_offset_kotor?: number | string | null;
      note: string | null;
      profile: ProfileJoin | ProfileJoin[] | null;
    } | null;

    if (!row) return;

    const total = Number(row.total_amount ?? 0);
    const offset =
      Number(row.debt_offset_putih ?? 0) + Number(row.debt_offset_kotor ?? 0);

    queueDiscordEvent({
      title: "Pendapatan Dibayar",
      tone: "gold",
      actor: toActor(row.profile),
      fields: [
        { name: "Total", value: formatCurrency(total) },
        ...(offset > 0
          ? [
              { name: "Potongan hutang", value: formatCurrency(offset) },
              { name: "Dibayar bersih", value: formatCurrency(total - offset) },
            ]
          : []),
        {
          name: "Setoran",
          value: `${formatNumber(Number(row.deposit_count ?? 0))} setoran`,
        },
      ],
      note: row.note,
      url: `${getSiteUrl()}/payroll`,
    });
  } catch (error) {
    console.error("Notifikasi Discord (pendapatan dibayar) gagal:", error);
  }
}

export function notifyAnnouncementPublished(input: {
  actor: Actor;
  title: string;
  body: string;
  isPinned?: boolean;
  isPopup?: boolean;
}): void {
  if (!isDiscordNotificationConfigured()) return;

  const flags: string[] = [];
  if (input.isPinned) flags.push("Tersemat");
  if (input.isPopup) flags.push("Popup");

  const payload: DiscordEventPayload = {
    title: "Pengumuman Baru",
    tone: "gold",
    description: input.body,
    fields: [
      {
        name: "Judul",
        value: input.title,
      },
      {
        name: "Diterbitkan oleh",
        value: `${input.actor.name} (@${input.actor.username})`,
      },
      { name: "Jenis", value: flags.length > 0 ? flags.join(" · ") : "Biasa" },
    ],
    url: `${getSiteUrl()}/announcements`,
  };

  queueDiscordEvent(payload);
}

export function notifyMemberRegistered(input: {
  name: string;
  username: string;
}): void {
  if (!isDiscordNotificationConfigured()) return;

  queueDiscordEvent(
    {
      title: "Pendaftaran Anggota Baru",
      tone: "info",
      fields: [
        {
          name: "Calon anggota",
          value: `${input.name} (@${input.username})`,
        },
        { name: "Status", value: "Menunggu persetujuan Oyabun" },
      ],
      url: `${getSiteUrl()}/organization?tab=pending`,
    },
    { mention: true }
  );
}
