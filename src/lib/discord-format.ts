/**
 * Pembentuk pesan webhook Discord: notifikasi antrean baru, kabar
 * kejadian (keputusan, pendapatan, pengumuman, pendaftaran), dan rekap
 * berkala. Dipisah dari pengirim (`src/lib/discord.ts`) supaya bisa diuji
 * tanpa jaringan dan tanpa Next.js (lihat `scripts/discord-test.mjs`).
 */

export type DiscordQueueKind = "withdraw" | "setoran" | "crafting" | "bisnis";

export type DiscordTone = "approved" | "rejected" | "info" | "gold";

export interface DiscordEventPayload {
  title: string;
  tone: DiscordTone;
  /** Anggota yang terkait (pemilik pengajuan / anggota yang dibayar). */
  actor?: {
    name: string;
    username: string;
    rank?: string | null;
  };
  /** Baris barang / detail; judul field diatur `linesLabel`. */
  lines?: string[];
  linesLabel?: string;
  /** Kutipan singkat, mis. isi pengumuman. */
  description?: string;
  /** Bidang tambahan, mis. { name: "Alasan", value: "..." }. */
  fields?: { name: string; value: string }[];
  note?: string | null;
  /** Teks footer; bawaan "Jigokubara-Gumi · Notifikasi". */
  footer?: string;
  /** Tautan absolut ke halaman terkait. */
  url: string;
}

export interface DiscordQueuePayload {
  kind: DiscordQueueKind;
  /** Hanya untuk withdraw: tandai permintaan preorder. */
  preorder?: boolean;
  actor: {
    name: string;
    username: string;
    rank?: string | null;
  };
  /** Baris barang, mis. "Paketan Borax × 300 Pcs". */
  lines: string[];
  /** Bidang tambahan, mis. { name: "Total", value: "$KK490.000" }. */
  fields?: { name: string; value: string }[];
  note?: string | null;
  /** Tautan absolut ke halaman Persetujuan, mis. https://.../persetujuan?tab=withdraw */
  url: string;
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title: string;
  url?: string;
  description?: string;
  color: number;
  fields: DiscordEmbedField[];
  footer: { text: string };
  timestamp: string;
}

export interface DiscordWebhookBody {
  username: string;
  content?: string;
  allowed_mentions: { parse: string[] };
  embeds: DiscordEmbed[];
}

export interface DiscordBodyOptions {
  /** ID role yang di-mention; diabaikan bila bukan angka. */
  mentionRoleId?: string | null;
  username?: string;
  /** Waktu untuk timestamp (memudahkan pengujian). */
  now?: Date;
}

const WEBHOOK_USERNAME = "Jigokubara-Gumi";
const FOOTER_TEXT = "Jigokubara-Gumi · Antrean Persetujuan";
const EVENT_FOOTER_TEXT = "Jigokubara-Gumi · Notifikasi";

const MAX_LINES = 10;
/** Batas panjang nilai field embed menurut Discord. */
const MAX_FIELD_VALUE = 1024;
const MAX_TITLE = 256;
const MAX_NOTE = 500;
const MAX_DESCRIPTION = 600;

const TITLES: Record<DiscordQueueKind, string> = {
  withdraw: "Permintaan Withdraw Baru",
  setoran: "Laporan Setoran Wajib Baru",
  crafting: "Laporan Crafting Baru",
  bisnis: "Transaksi Bisnis Baru",
};

const COLORS: Record<DiscordQueueKind, number> = {
  withdraw: 0xc5a133,
  setoran: 0x34d399,
  crafting: 0x60a5fa,
  bisnis: 0xa78bfa,
};

const TONE_COLORS: Record<DiscordTone, number> = {
  approved: 0x34d399,
  rejected: 0xf87171,
  info: 0x60a5fa,
  gold: 0xc5a133,
};

function truncateText(value: string, max: number): string {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function normalizeMentionRole(roleId: string | null | undefined): string | null {
  const value = (roleId ?? "").trim();
  return /^\d{5,25}$/.test(value) ? value : null;
}

/** URL webhook Discord yang sah (discord.com atau discordapp.com). */
export function isDiscordWebhookUrl(value: string): boolean {
  return /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(
    value.trim()
  );
}

/** Baris barang menjadi nilai field, dibatasi 10 baris pertama. */
export function formatQueueLines(lines: string[]): string {
  const cleaned = lines.map((line) => line.trim()).filter(Boolean);

  if (cleaned.length === 0) return "—";

  const visible = cleaned.slice(0, MAX_LINES).map((line) => `• ${line}`);
  const rest = cleaned.length - MAX_LINES;

  if (rest > 0) visible.push(`+${rest} lainnya`);

  return truncateText(visible.join("\n"), MAX_FIELD_VALUE);
}

function actorLine(actor: {
  name: string;
  username: string;
  rank?: string | null;
}): string {
  const base = `${actor.name} (@${actor.username})`;
  return actor.rank ? `${base} · ${actor.rank}` : base;
}

function appendExtraFields(
  fields: DiscordEmbedField[],
  extra: { name: string; value: string }[] | undefined
) {
  for (const field of extra ?? []) {
    const name = field.name.trim();
    const value = field.value.trim();
    if (!name || !value) continue;
    fields.push({
      name: truncateText(name, 256),
      value: truncateText(value, MAX_FIELD_VALUE),
    });
  }
}

export function buildQueueEmbed(
  payload: DiscordQueuePayload,
  now: Date = new Date()
): DiscordEmbed {
  const fields: DiscordEmbedField[] = [
    { name: "Anggota", value: truncateText(actorLine(payload.actor), MAX_FIELD_VALUE) },
    {
      name: payload.kind === "crafting" ? "Detail" : "Barang",
      value: formatQueueLines(payload.lines),
    },
  ];

  appendExtraFields(fields, payload.fields);

  const note = (payload.note ?? "").trim();
  if (note) {
    fields.push({ name: "Catatan", value: truncateText(note, MAX_NOTE) });
  }

  const title =
    payload.kind === "withdraw" && payload.preorder
      ? "Permintaan Preorder Baru"
      : TITLES[payload.kind];

  return {
    title: truncateText(title, MAX_TITLE),
    url: payload.url,
    color: COLORS[payload.kind],
    fields,
    footer: { text: FOOTER_TEXT },
    timestamp: now.toISOString(),
  };
}

export function buildEventEmbed(
  payload: DiscordEventPayload,
  now: Date = new Date()
): DiscordEmbed {
  const fields: DiscordEmbedField[] = [];

  if (payload.actor) {
    fields.push({
      name: "Anggota",
      value: truncateText(actorLine(payload.actor), MAX_FIELD_VALUE),
    });
  }

  if (payload.lines && payload.lines.length > 0) {
    fields.push({
      name: truncateText(payload.linesLabel ?? "Barang", 256),
      value: formatQueueLines(payload.lines),
    });
  }

  appendExtraFields(fields, payload.fields);

  const note = (payload.note ?? "").trim();
  if (note) {
    fields.push({ name: "Catatan", value: truncateText(note, MAX_NOTE) });
  }

  const description = (payload.description ?? "").trim();

  return {
    title: truncateText(payload.title, MAX_TITLE),
    url: payload.url,
    ...(description
      ? { description: truncateText(description, MAX_DESCRIPTION) }
      : {}),
    color: TONE_COLORS[payload.tone],
    fields,
    footer: { text: (payload.footer ?? "").trim() || EVENT_FOOTER_TEXT },
    timestamp: now.toISOString(),
  };
}

function withMention(
  embed: DiscordEmbed,
  options: DiscordBodyOptions = {},
  allowMention = true
): DiscordWebhookBody {
  const body: DiscordWebhookBody = {
    username: options.username ?? WEBHOOK_USERNAME,
    allowed_mentions: { parse: ["roles"] },
    embeds: [embed],
  };

  const roleId = allowMention ? normalizeMentionRole(options.mentionRoleId) : null;
  if (roleId) {
    body.content = `<@&${roleId}>`;
  }

  return body;
}

export function buildQueueWebhookBody(
  payload: DiscordQueuePayload,
  options: DiscordBodyOptions = {}
): DiscordWebhookBody {
  return withMention(buildQueueEmbed(payload, options.now), options);
}

export interface DiscordEventBodyOptions extends DiscordBodyOptions {
  /** Mention role hanya dipasang bila true (mis. pendaftar baru). */
  mention?: boolean;
}

export function buildEventWebhookBody(
  payload: DiscordEventPayload,
  options: DiscordEventBodyOptions = {}
): DiscordWebhookBody {
  return withMention(
    buildEventEmbed(payload, options.now),
    options,
    options.mention === true
  );
}

/** Pesan uji untuk tombol "Kirim pesan uji" di Pengaturan. */
export function buildTestWebhookBody(
  siteUrl: string,
  options: DiscordBodyOptions = {}
): DiscordWebhookBody {
  const base = siteUrl.replace(/\/$/, "");

  const embed: DiscordEmbed = {
    title: "Uji Notifikasi Discord",
    url: `${base}/persetujuan`,
    description:
      "Webhook tersambung. Pengajuan baru, keputusan, pendapatan, pengumuman, pendaftar baru, dan rekap berkala akan dikirim ke channel ini.",
    color: COLORS.withdraw,
    fields: [],
    footer: { text: FOOTER_TEXT },
    timestamp: (options.now ?? new Date()).toISOString(),
  };

  return withMention(embed, options);
}
