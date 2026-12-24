/**
 * Periode dan isi rekap berkala Discord (mingguan/bulanan).
 *
 * Modul murni tanpa Next.js/Supabase agar bisa diuji dan dipakai oleh
 * `scripts/discord-recap.mjs`. Semua batas hari memakai WIB (+07:00).
 * Rekap selalu menutup periode yang sudah selesai:
 * - mingguan: 7 hari penuh sebelum hari ini (Senin–Minggu bila dijalankan Senin),
 * - bulanan: bulan kalender sebelumnya penuh.
 */

import type { DiscordEventPayload } from "./discord-format";

export type RecapMode = "mingguan" | "bulanan";

export interface RecapPeriod {
  mode: RecapMode;
  /** Tanggal WIB pertama yang tercakup (YYYY-MM-DD, inklusif). */
  startDate: string;
  /** Tanggal WIB setelah periode (YYYY-MM-DD, eksklusif). */
  endDate: string;
  /** Batas awal dalam bentuk timestamp +07:00 untuk PostgREST. */
  startIso: string;
  /** Batas akhir (eksklusif) dalam bentuk timestamp +07:00. */
  endIso: string;
  /** Label manusiawi, mis. "14–20 Des 2026" atau "Desember 2026". */
  label: string;
}

export interface RecapStats {
  newMembers: number;
  approvedOrders: number;
  verifiedDeposits: number;
  /** Nominal setoran terverifikasi, sudah diformat mis. "$KK1.250.000". */
  depositValueText: string;
  approvedCrafting: number;
  approvedBusiness: number;
  paidPayrolls: number;
  /** Total pendapatan dibayar, sudah diformat mis. "$KK850.000". */
  payrollTotalText: string;
  treasuryPutihText: string;
  treasuryMerahText: string;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const MONTHS_LONG = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const numberFormatter = new Intl.NumberFormat("id-ID");

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseDateOnly(value: string): DateParts {
  const match = DATE_ONLY.exec(value);
  if (!match) {
    throw new Error(`Tanggal tidak valid: "${value}" (format YYYY-MM-DD).`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));

  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Tanggal tidak valid: "${value}".`);
  }

  return { year, month, day };
}

function formatDateOnly(parts: DateParts): string {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function addDays(value: string, delta: number): string {
  const { year, month, day } = parseDateOnly(value);
  const shifted = new Date(Date.UTC(year, month - 1, day) + delta * DAY_MS);
  return formatDateOnly({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

function formatFullDate(value: string): string {
  const { year, month, day } = parseDateOnly(value);
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

/** Tanggal hari ini menurut WIB, mis. "2026-12-21". */
export function wibToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const pick = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/**
 * Menentukan rentang rekap berdasarkan tanggal WIB hari ini.
 * `todayWib` boleh diisi untuk pengujian.
 */
export function resolveRecapPeriod(
  mode: RecapMode,
  todayWib: string = wibToday()
): RecapPeriod {
  parseDateOnly(todayWib);

  if (mode === "mingguan") {
    const endDate = todayWib;
    const startDate = addDays(endDate, -7);
    const coveredEnd = addDays(endDate, -1);
    const start = parseDateOnly(startDate);
    const finish = parseDateOnly(coveredEnd);

    const label =
      start.year === finish.year && start.month === finish.month
        ? `${start.day}–${finish.day} ${MONTHS_SHORT[finish.month - 1]} ${finish.year}`
        : `${formatFullDate(startDate)} – ${formatFullDate(coveredEnd)}`;

    return {
      mode,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00+07:00`,
      endIso: `${endDate}T00:00:00+07:00`,
      label,
    };
  }

  const today = parseDateOnly(todayWib);
  const monthStart = new Date(Date.UTC(today.year, today.month - 1, 1));
  const previousStart = new Date(Date.UTC(today.year, today.month - 2, 1));

  const endDate = formatDateOnly({
    year: monthStart.getUTCFullYear(),
    month: monthStart.getUTCMonth() + 1,
    day: 1,
  });
  const startDate = formatDateOnly({
    year: previousStart.getUTCFullYear(),
    month: previousStart.getUTCMonth() + 1,
    day: 1,
  });
  const previous = parseDateOnly(startDate);

  return {
    mode,
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00+07:00`,
    endIso: `${endDate}T00:00:00+07:00`,
    label: `${MONTHS_LONG[previous.month - 1]} ${previous.year}`,
  };
}

export function buildRecapPayload(input: {
  period: RecapPeriod;
  stats: RecapStats;
  siteUrl: string;
}): DiscordEventPayload {
  const { period, stats } = input;
  const num = (value: number) => numberFormatter.format(Math.max(0, value));
  const base = input.siteUrl.trim().replace(/\/+$/, "");

  return {
    title: period.mode === "bulanan" ? "Rekap Bulanan" : "Rekap Mingguan",
    tone: period.mode === "bulanan" ? "gold" : "info",
    description: `Aktivitas organisasi ${period.label} (WIB).`,
    fields: [
      { name: "Anggota baru", value: `${num(stats.newMembers)} anggota` },
      {
        name: "Withdraw",
        value: `${num(stats.approvedOrders)} disetujui/selesai`,
      },
      {
        name: "Setoran",
        value: `${num(stats.verifiedDeposits)} diverifikasi · ${stats.depositValueText}`,
      },
      { name: "Crafting", value: `${num(stats.approvedCrafting)} disetujui` },
      { name: "Bisnis", value: `${num(stats.approvedBusiness)} disetujui` },
      {
        name: "Pendapatan",
        value: `${num(stats.paidPayrolls)} dibayar · ${stats.payrollTotalText}`,
      },
      {
        name: "Saldo brankas",
        value: `Uang Putih ${stats.treasuryPutihText}\nUang Merah ${stats.treasuryMerahText}`,
      },
    ],
    footer: "Jigokubara-Gumi · Rekap",
    url: `${base}/dashboard`,
  };
}
