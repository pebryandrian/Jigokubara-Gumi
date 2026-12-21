import "server-only";

import { createClient } from "@/lib/supabase/server";
import { jakartaMonthKey, monthBuckets } from "@/lib/trend";

export interface TrendPoint {
  key: string;
  label: string;
  a: number;
  b: number;
}

export interface CashflowTrend {
  points: TrendPoint[];
  totalIn: number;
  totalOut: number;
  error?: string;
}

export interface ActivityTrend {
  points: TrendPoint[];
  totalDeposits: number;
  totalWithdraws: number;
  error?: string;
}

export const TREND_MONTHS = 6;

function emptyPoints(months: number): TrendPoint[] {
  return monthBuckets(months).map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    a: 0,
    b: 0,
  }));
}

export function emptyCashflowTrend(months = TREND_MONTHS): CashflowTrend {
  return { points: emptyPoints(months), totalIn: 0, totalOut: 0 };
}

export function emptyActivityTrend(months = TREND_MONTHS): ActivityTrend {
  return { points: emptyPoints(months), totalDeposits: 0, totalWithdraws: 0 };
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Arus kas brankas uang per bulan (disetujui): masuk (masuk/setoran)
 * melawan keluar (keluar/penarikan).
 */
export async function getTreasuryTrend(
  months = TREND_MONTHS
): Promise<CashflowTrend> {
  const supabase = await createClient();
  const buckets = monthBuckets(months);
  const startIso = buckets[0]?.startIso ?? new Date().toISOString();

  const { data, error } = await supabase
    .from("treasury_transactions")
    .select("type, amount, created_at")
    .eq("status", "disetujui")
    .gte("created_at", startIso);

  if (error) {
    return { ...emptyCashflowTrend(months), error: "Tren kas tidak dapat dimuat." };
  }

  const grouped = new Map<string, { a: number; b: number }>(
    buckets.map((bucket) => [bucket.key, { a: 0, b: 0 }])
  );

  for (const raw of (data ?? []) as Record<string, unknown>[]) {
    const key = jakartaMonthKey(String(raw.created_at));
    const slot = grouped.get(key);
    if (!slot) continue;

    const amount = toNumber(raw.amount);
    const type = String(raw.type);

    if (type === "masuk" || type === "setoran") {
      slot.a += amount;
    } else if (type === "keluar" || type === "penarikan") {
      slot.b += amount;
    }
  }

  const points: TrendPoint[] = buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    a: grouped.get(bucket.key)?.a ?? 0,
    b: grouped.get(bucket.key)?.b ?? 0,
  }));

  return {
    points,
    totalIn: points.reduce((sum, point) => sum + point.a, 0),
    totalOut: points.reduce((sum, point) => sum + point.b, 0),
  };
}

/**
 * Aktivitas anggota per bulan: jumlah setoran diverifikasi (a) dan
 * jumlah withdraw disetujui/selesai (b).
 */
export async function getActivityTrend(
  months = TREND_MONTHS
): Promise<ActivityTrend> {
  const supabase = await createClient();
  const buckets = monthBuckets(months);
  const startIso = buckets[0]?.startIso ?? new Date().toISOString();

  const [depositsRes, ordersRes] = await Promise.all([
    supabase
      .from("deposits")
      .select("id, created_at")
      .eq("status", "diverifikasi")
      .gte("created_at", startIso),
    supabase
      .from("orders")
      .select("id, created_at")
      .in("status", ["disetujui", "selesai"])
      .gte("created_at", startIso),
  ]);

  if (depositsRes.error || ordersRes.error) {
    return {
      ...emptyActivityTrend(months),
      error: "Tren aktivitas tidak dapat dimuat.",
    };
  }

  const depositCounts = new Map<string, number>(buckets.map((b) => [b.key, 0]));
  const orderCounts = new Map<string, number>(buckets.map((b) => [b.key, 0]));

  for (const row of (depositsRes.data ?? []) as { created_at: string }[]) {
    const key = jakartaMonthKey(row.created_at);
    if (depositCounts.has(key)) {
      depositCounts.set(key, (depositCounts.get(key) ?? 0) + 1);
    }
  }

  for (const row of (ordersRes.data ?? []) as { created_at: string }[]) {
    const key = jakartaMonthKey(row.created_at);
    if (orderCounts.has(key)) {
      orderCounts.set(key, (orderCounts.get(key) ?? 0) + 1);
    }
  }

  const points: TrendPoint[] = buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    a: depositCounts.get(bucket.key) ?? 0,
    b: orderCounts.get(bucket.key) ?? 0,
  }));

  return {
    points,
    totalDeposits: points.reduce((sum, point) => sum + point.a, 0),
    totalWithdraws: points.reduce((sum, point) => sum + point.b, 0),
  };
}
