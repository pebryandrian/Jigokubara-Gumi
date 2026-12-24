// Rekap berkala ke Discord (mingguan/bulanan).
//
//   npm run recap -- --mingguan           -> kirim rekap 7 hari terakhir
//   npm run recap -- --bulanan            -> kirim rekap bulan lalu
//   npm run recap -- --mingguan --kering  -> tampilkan payload tanpa mengirim
//   npm run recap -- --bulanan --akhir=2027-01-01 --kering
//
// Rekap selalu menutup periode yang sudah selesai (WIB):
// - mingguan: 7 hari penuh sebelum hari ini,
// - bulanan: bulan kalender sebelumnya penuh.
//
// Membutuhkan NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, dan
// DISCORD_WEBHOOK_URL (atau DISCORD_RECAP_WEBHOOK_URL untuk channel khusus).
// Di lokal nilai dibaca dari .env.local; environment proses menimpa isinya.

import fs from "node:fs";
import path from "node:path";
import {
  buildEventWebhookBody,
  isDiscordWebhookUrl,
} from "../src/lib/discord-format.ts";
import {
  buildRecapPayload,
  resolveRecapPeriod,
  wibToday,
} from "../src/lib/discord-recap.ts";
import { formatCurrency } from "../src/lib/currency.ts";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  const fromFile = {};

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const index = trimmed.indexOf("=");
      fromFile[trimmed.slice(0, index).trim()] = trimmed
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }

  return { ...fromFile, ...process.env };
}

const env = loadEnv();
const args = new Set(process.argv.slice(2));
const dryRun = args.has("--kering") || args.has("--batal");

const modeFlags = ["--mingguan", "--bulanan"].filter((flag) => args.has(flag));
if (modeFlags.length > 1) {
  console.error("Pilih salah satu: --mingguan atau --bulanan.");
  process.exit(1);
}
const mode = modeFlags[0] === "--bulanan" ? "bulanan" : "mingguan";

const endArg = process.argv.slice(2).find((arg) => arg.startsWith("--akhir="));
const todayWib = endArg ? endArg.slice("--akhir=".length).trim() : wibToday();

let period;
try {
  period = resolveRecapPeriod(mode, todayWib);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
const siteUrl =
  (env.NEXT_PUBLIC_SITE_URL ?? "").trim() ||
  "https://jigokubara-gumi.vercel.app";
const webhookUrl = (
  env.DISCORD_RECAP_WEBHOOK_URL ||
  env.DISCORD_WEBHOOK_URL ||
  ""
).trim();

function isAllowedWebhook(value) {
  if (isDiscordWebhookUrl(value)) return true;
  // Server tiruan lokal untuk pengujian skrip di komputer sendiri.
  return /^http:\/\/localhost:\d+\/api\/webhooks\/\d+\/[\w-]+$/.test(value);
}

if (!url || !key) {
  console.error(
    "NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib tersedia."
  );
  process.exit(1);
}

if (!dryRun && !isAllowedWebhook(webhookUrl)) {
  console.error(
    "DISCORD_WEBHOOK_URL belum diatur atau tidak valid (harus URL webhook discord.com)."
  );
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
};

async function fetchRows(pathWithQuery) {
  const target = `${url}/rest/v1/${pathWithQuery}`;
  let lastError;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(target, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const json = JSON.parse(text);
      return Array.isArray(json) ? json : [];
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Permintaan gagal.");
}

function range(column) {
  return `&${column}=gte.${encodeURIComponent(period.startIso)}&${column}=lt.${encodeURIComponent(
    period.endIso
  )}`;
}

function sumField(rows, field) {
  return rows.reduce((total, row) => {
    const value = Number(row[field] ?? 0);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

async function collectStats() {
  const [
    members,
    orders,
    deposits,
    crafting,
    business,
    payrolls,
    treasury,
  ] = await Promise.all([
    fetchRows(`profiles?select=id&status=eq.active${range("created_at")}`),
    fetchRows(
      `orders?select=id&status=${encodeURIComponent("in.(disetujui,selesai)")}${range("decided_at")}`
    ),
    fetchRows(
      `deposits?select=id,value&status=eq.diverifikasi${range("verified_at")}`
    ),
    fetchRows(
      `crafting_requests?select=id&status=eq.disetujui${range("decided_at")}`
    ),
    fetchRows(
      `business_deals?select=id&status=eq.disetujui${range("decided_at")}`
    ),
    fetchRows(`payrolls?select=id,total_amount${range("created_at")}`),
    fetchRows("treasury_overview?select=code,balance"),
  ]);

  const balanceOf = (code) => {
    const row = treasury.find((entry) => entry.code === code);
    const value = Number(row?.balance ?? 0);
    return Number.isFinite(value) ? value : 0;
  };

  return {
    newMembers: members.length,
    approvedOrders: orders.length,
    verifiedDeposits: deposits.length,
    depositValueText: formatCurrency(sumField(deposits, "value")),
    approvedCrafting: crafting.length,
    approvedBusiness: business.length,
    paidPayrolls: payrolls.length,
    payrollTotalText: formatCurrency(sumField(payrolls, "total_amount")),
    treasuryPutihText: formatCurrency(balanceOf("putih")),
    treasuryMerahText: formatCurrency(balanceOf("merah")),
  };
}

async function postWebhook(target, body) {
  let lastError;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8_000),
      });

      if (res.ok) return;

      const text = await res.text().catch(() => "");
      lastError = new Error(
        `Discord membalas HTTP ${res.status}${text ? `: ${text.slice(0, 150)}` : ""}`
      );

      // 4xx selain 429 tidak akan berhasil bila diulang.
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
    } catch (error) {
      lastError = error;
    }

    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Webhook gagal.");
}

try {
  const stats = await collectStats();
  const payload = buildRecapPayload({ period, stats, siteUrl });
  const body = buildEventWebhookBody(payload, { mention: false });

  if (dryRun) {
    console.log(`Rekap ${mode} ${period.label} (mode kering):`);
    console.log(JSON.stringify(body, null, 2));
  } else {
    await postWebhook(webhookUrl, body);
    console.log(`Rekap ${mode} ${period.label} terkirim.`);
  }
} catch (error) {
  console.error(
    "Rekap Discord gagal:",
    error instanceof Error ? error.message : error
  );
  process.exit(1);
}
