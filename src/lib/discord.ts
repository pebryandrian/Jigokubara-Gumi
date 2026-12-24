import "server-only";

import { after } from "next/server";
import {
  buildEventWebhookBody,
  buildQueueWebhookBody,
  buildTestWebhookBody,
  isDiscordWebhookUrl,
  type DiscordEventPayload,
  type DiscordQueuePayload,
} from "@/lib/discord-format";

const WEBHOOK_TIMEOUT_MS = 8_000;

function getWebhookUrl(): string | null {
  const raw = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!raw) return null;
  if (isDiscordWebhookUrl(raw)) return raw;
  // Mode pengembangan: izinkan server tiruan lokal untuk menguji webhook.
  if (
    process.env.NODE_ENV !== "production" &&
    /^http:\/\/localhost:\d+\/api\/webhooks\/\d+\/[\w-]+$/.test(raw)
  ) {
    return raw;
  }
  return null;
}

function warnInvalidWebhook(): void {
  if (process.env.DISCORD_WEBHOOK_URL?.trim()) {
    console.error(
      "DISCORD_WEBHOOK_URL tidak valid (harus URL webhook discord.com)."
    );
  }
}

function webhookOptions() {
  return { mentionRoleId: process.env.DISCORD_MENTION_ROLE_ID ?? null };
}

/** True bila DISCORD_WEBHOOK_URL terisi dan berbentuk URL webhook Discord. */
export function isDiscordNotificationConfigured(): boolean {
  return getWebhookUrl() !== null;
}

interface PostResult {
  ok: boolean;
  status?: number;
  error?: string;
}

async function postWebhook(url: string, body: unknown): Promise<PostResult> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      cache: "no-store",
    });

    if (response.ok) return { ok: true, status: response.status };

    const text = await response.text().catch(() => "");
    console.error(
      `Discord webhook gagal: HTTP ${response.status} ${text.slice(0, 200)}`
    );
    return {
      ok: false,
      status: response.status,
      error: `Discord membalas HTTP ${response.status}.`,
    };
  } catch (error) {
    console.error("Discord webhook tidak dapat dihubungi:", error);
    return { ok: false, error: "Tidak dapat menghubungi Discord." };
  }
}

/** Mengirim body setelah respons selesai; tidak pernah melempar galat. */
function scheduleWebhook(url: string, body: unknown): void {
  try {
    after(async () => {
      await postWebhook(url, body);
    });
  } catch (error) {
    console.error("Notifikasi Discord tidak dapat dijadwalkan:", error);
  }
}

/**
 * Notifikasi antrean baru (withdraw/preorder, setoran, crafting, bisnis).
 * Mention role dipasang bila `DISCORD_MENTION_ROLE_ID` diatur.
 */
export function queueDiscordNotification(payload: DiscordQueuePayload): void {
  const url = getWebhookUrl();
  if (!url) {
    warnInvalidWebhook();
    return;
  }

  scheduleWebhook(url, buildQueueWebhookBody(payload, webhookOptions()));
}

/**
 * Kabar kejadian (keputusan, pendapatan, pengumuman, pendaftar baru).
 * Mention role hanya dipasang bila `options.mention` true.
 */
export function queueDiscordEvent(
  payload: DiscordEventPayload,
  options: { mention?: boolean } = {}
): void {
  const url = getWebhookUrl();
  if (!url) {
    warnInvalidWebhook();
    return;
  }

  scheduleWebhook(
    url,
    buildEventWebhookBody(payload, {
      ...webhookOptions(),
      mention: options.mention === true,
    })
  );
}

/** Pesan uji langsung (ditampilkan hasilnya ke Oyabun di Pengaturan). */
export async function sendDiscordTestNotification(
  siteUrl: string
): Promise<{ ok: boolean; error?: string }> {
  const url = getWebhookUrl();
  if (!url) {
    return {
      ok: false,
      error: "DISCORD_WEBHOOK_URL belum diatur atau tidak valid.",
    };
  }

  const result = await postWebhook(
    url,
    buildTestWebhookBody(siteUrl, webhookOptions())
  );
  if (result.ok) return { ok: true };

  if (
    result.status === 401 ||
    result.status === 403 ||
    result.status === 404
  ) {
    return {
      ok: false,
      error: `Webhook ditolak Discord (HTTP ${result.status}). Periksa URL webhook.`,
    };
  }
  if (result.status === 429) {
    return {
      ok: false,
      error: "Discord membatasi pengiriman (HTTP 429). Coba lagi sebentar.",
    };
  }

  return { ok: false, error: result.error ?? "Pesan uji gagal dikirim." };
}
