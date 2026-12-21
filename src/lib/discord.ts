import "server-only";

import { after } from "next/server";
import {
  buildQueueWebhookBody,
  buildTestWebhookBody,
  isDiscordWebhookUrl,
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

/**
 * Mengirim notifikasi antrean baru setelah respons server selesai, sehingga
 * anggota tidak menunggu Discord. Kegagalan Discord hanya dicatat di log dan
 * tidak pernah menggagalkan aksi di aplikasi.
 */
export function queueDiscordNotification(payload: DiscordQueuePayload): void {
  const url = getWebhookUrl();
  if (!url) {
    if (process.env.DISCORD_WEBHOOK_URL?.trim()) {
      console.error(
        "DISCORD_WEBHOOK_URL tidak valid (harus URL webhook discord.com)."
      );
    }
    return;
  }

  const body = buildQueueWebhookBody(payload, webhookOptions());

  try {
    after(async () => {
      await postWebhook(url, body);
    });
  } catch (error) {
    console.error("Notifikasi Discord tidak dapat dijadwalkan:", error);
  }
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

  const result = await postWebhook(url, buildTestWebhookBody(siteUrl, webhookOptions()));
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
