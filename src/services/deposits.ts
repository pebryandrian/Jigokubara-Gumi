import "server-only";

import { createClient } from "@/lib/supabase/server";
import { getProofUrls } from "@/services/proofs";
import { packSizeFromContents } from "@/lib/stock";
import type {
  Deposit,
  DepositPeriod,
  DepositProgress,
  DepositRule,
  DepositStatus,
  EarningsRow,
  ItemUnit,
  OrderPaymentStatus,
  Payroll,
} from "@/types";

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function periodBounds(period: DepositPeriod, reference = new Date()) {
  // Jakarta = UTC+7, tanpa DST.
  const jakarta = new Date(reference.getTime() + 7 * 60 * 60 * 1000);
  const dateOnly = new Date(
    Date.UTC(jakarta.getUTCFullYear(), jakarta.getUTCMonth(), jakarta.getUTCDate())
  );

  const toIso = (date: Date) => date.toISOString().slice(0, 10);

  if (period === "harian") {
    const iso = toIso(dateOnly);
    return { start: iso, end: iso };
  }

  const dayOfWeek = dateOnly.getUTCDay() === 0 ? 7 : dateOnly.getUTCDay();
  const start = new Date(dateOnly);
  start.setUTCDate(start.getUTCDate() - (dayOfWeek - 1));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);

  return { start: toIso(start), end: toIso(end) };
}

export async function listDepositRules(options?: {
  includeInactive?: boolean;
}): Promise<{ items: DepositRule[]; error?: string }> {
  const supabase = await createClient();

  let query = supabase
    .from("deposit_rules")
    .select(
      "id, item_id, target_quantity, period, is_active, note, created_at, updated_at"
    )
    .order("created_at", { ascending: true });

  if (!options?.includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;

  if (error) {
    return { items: [], error: "Aturan setoran tidak dapat dimuat." };
  }

  const rows = (data ?? []) as DepositRule[];
  const itemIds = rows.map((row) => row.item_id);

  let itemMap = new Map<
    string,
    {
      name: string;
      unit: ItemUnit;
      deposit_price: number | null;
      pack_size: number;
    }
  >();

  if (itemIds.length > 0) {
    const { data: items } = await supabase
      .from("items")
      .select("id, name, unit, deposit_price, pack_contents")
      .in("id", itemIds);

    itemMap = new Map(
      (
        (items ?? []) as {
          id: string;
          name: string;
          unit: ItemUnit;
          deposit_price: number | null;
          pack_contents: string | null;
        }[]
      ).map((item) => [
        item.id,
        {
          name: item.name,
          unit: item.unit,
          deposit_price:
            item.deposit_price === null ? null : Number(item.deposit_price),
          pack_size: packSizeFromContents(item.pack_contents),
        },
      ])
    );
  }

  return {
    items: rows.map((row) => ({
      ...row,
      item_name: itemMap.get(row.item_id)?.name ?? null,
      unit: itemMap.get(row.item_id)?.unit ?? null,
      deposit_price: itemMap.get(row.item_id)?.deposit_price ?? null,
      pack_size: itemMap.get(row.item_id)?.pack_size ?? 1,
    })),
  };
}

async function attachDepositItems(
  rows: Deposit[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<Deposit[]> {
  if (rows.length === 0) return rows;

  const itemIds = [...new Set(rows.map((row) => row.item_id))];
  const { data } = await supabase
    .from("items")
    .select("id, name, unit, image_path, pack_contents")
    .in("id", itemIds);

  const itemMap = new Map(
    (
      (data ?? []) as {
        id: string;
        name: string;
        unit: ItemUnit;
        image_path: string | null;
        pack_contents: string | null;
      }[]
    ).map((item) => [item.id, item])
  );

  return rows.map((row) => ({
    ...row,
    item_name: itemMap.get(row.item_id)?.name ?? null,
    unit: itemMap.get(row.item_id)?.unit ?? null,
    item_image: itemMap.get(row.item_id)?.image_path ?? null,
    pack_contents: itemMap.get(row.item_id)?.pack_contents ?? null,
  }));
}

const DEPOSIT_COLUMNS =
  "id, user_id, item_id, rule_id, quantity, unit_price, value, status, period_start, period_end, note, verified_by, verified_at, rejection_reason, payroll_id, batch_id, proof_path, payment_status, created_at";

/** Dipakai bila database belum menjalankan migrasi 0025. */
const DEPOSIT_COLUMNS_LEGACY =
  "id, user_id, item_id, rule_id, quantity, unit_price, value, status, period_start, period_end, note, verified_by, verified_at, rejection_reason, payroll_id, batch_id, proof_path, created_at";

function isMissingPaymentColumn(message: string | undefined) {
  if (!message) return false;
  return (
    /payment_status/i.test(message) &&
    /(does not exist|schema cache|could not find)/i.test(message)
  );
}

function normalizeDeposit(row: Record<string, unknown>): Deposit {
  return {
    ...(row as unknown as Deposit),
    unit_price: toNumber(row.unit_price),
    value: toNumber(row.value),
    quantity: Number(row.quantity ?? 0),
    payment_status: row.payment_status === "lunas" ? "lunas" : "hutang",
  };
}

async function withProofUrls(rows: Deposit[]): Promise<Deposit[]> {
  if (rows.length === 0) return rows;

  const urls = await getProofUrls(rows.map((row) => row.proof_path));

  return rows.map((row) => ({
    ...row,
    proof_url: row.proof_path ? (urls.get(row.proof_path) ?? null) : null,
  }));
}

export async function listMyDeposits(options?: {
  status?: DepositStatus | "all";
  limit?: number;
}): Promise<{ items: Deposit[]; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { items: [], error: "Sesi tidak valid." };

  let query = supabase
    .from("deposits")
    .select(DEPOSIT_COLUMNS)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(options?.limit ?? 40);

  if (options?.status && options.status !== "all") {
    query = query.eq("status", options.status);
  }

  const initial = await query;
  const { data } = initial;
  let error = initial.error;
  let rawRows = (data ?? []) as Record<string, unknown>[];

  if (error && isMissingPaymentColumn(error.message)) {
    let legacy = supabase
      .from("deposits")
      .select(DEPOSIT_COLUMNS_LEGACY)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(options?.limit ?? 40);

    if (options?.status && options.status !== "all") {
      legacy = legacy.eq("status", options.status);
    }

    const retry = await legacy;
    error = retry.error;
    rawRows = (retry.data ?? []) as unknown as Record<string, unknown>[];
  }

  if (error) {
    return { items: [], error: "Riwayat setoran tidak dapat dimuat." };
  }

  const rows = rawRows.map(normalizeDeposit);
  return { items: await withProofUrls(await attachDepositItems(rows, supabase)) };
}

export async function getMyDepositProgress(): Promise<{
  progress: DepositProgress[];
  error?: string;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { progress: [], error: "Sesi tidak valid." };

  const rules = await listDepositRules();
  if (rules.error) return { progress: [], error: rules.error };
  if (rules.items.length === 0) return { progress: [] };

  const today = new Date().toISOString().slice(0, 10);
  const oldest = rules.items
    .map((rule) => periodBounds(rule.period).start)
    .sort()[0];

  const { data, error } = await supabase
    .from("deposits")
    .select("item_id, quantity, status, period_start")
    .eq("user_id", user.id)
    .gte("period_start", oldest)
    .neq("status", "ditolak");

  if (error) {
    return { progress: [], error: "Progres setoran tidak dapat dimuat." };
  }

  const rows = (data ?? []) as {
    item_id: string;
    quantity: number;
    status: DepositStatus;
    period_start: string;
  }[];

  const progress: DepositProgress[] = rules.items.map((rule) => {
    const bounds = periodBounds(rule.period);
    const current = rows.filter(
      (row) => row.item_id === rule.item_id && row.period_start === bounds.start
    );
    const verified = current
      .filter((row) => row.status === "diverifikasi")
      .reduce((sum, row) => sum + row.quantity, 0);
    const pending = current
      .filter((row) => row.status === "menunggu")
      .reduce((sum, row) => sum + row.quantity, 0);

    const ended = bounds.end < today;
    let status: DepositProgress["status"];

    if (verified >= rule.target_quantity) status = "terpenuhi";
    else if (ended) status = "terlambat";
    else if (verified + pending > 0) status = "kurang";
    else status = "belum";

    return {
      rule_id: rule.id,
      item_id: rule.item_id,
      item_name: rule.item_name ?? "Barang",
      unit: rule.unit ?? "pcs",
      target_quantity: rule.target_quantity,
      period: rule.period,
      period_start: bounds.start,
      period_end: bounds.end,
      verified_quantity: verified,
      pending_quantity: pending,
      deposit_price: rule.deposit_price ?? null,
      pack_size: rule.pack_size ?? 1,
      status,
    };
  });

  return { progress };
}

export interface DepositComplianceMember {
  user_id: string;
  name: string;
  username: string;
  verified: number;
  pending: number;
  met: boolean;
}

export interface DepositComplianceRule {
  rule_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  target_quantity: number;
  period: DepositPeriod;
  period_start: string;
  period_end: string;
  ended: boolean;
  total_members: number;
  met_members: number;
  /** Anggota aktif, yang belum memenuhi target lebih dulu. */
  members: DepositComplianceMember[];
}

/**
 * Kepatuhan seluruh anggota aktif terhadap aturan setoran wajib pada
 * periode berjalan. Dipakai peninjau (deposits.review) di /deposits untuk
 * melihat siapa yang belum memenuhi target.
 */
export async function getDepositCompliance(): Promise<{
  rules: DepositComplianceRule[];
  error?: string;
}> {
  const rules = await listDepositRules();
  if (rules.error) return { rules: [], error: rules.error };

  const activeRules = rules.items.filter((rule) => rule.is_active);
  if (activeRules.length === 0) return { rules: [] };

  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const planned = activeRules.map((rule) => ({
    rule,
    bounds: periodBounds(rule.period),
  }));

  const starts = [...new Set(planned.map((entry) => entry.bounds.start))];
  const itemIds = [...new Set(activeRules.map((rule) => rule.item_id))];

  const [membersRes, depositsRes] = await Promise.all([
    supabase
      .from("active_member_directory")
      .select("id, ic_name, username")
      .order("ic_name", { ascending: true }),
    supabase
      .from("deposits")
      .select("user_id, item_id, quantity, status, period_start")
      .in("item_id", itemIds)
      .in("period_start", starts)
      .neq("status", "ditolak"),
  ]);

  if (membersRes.error || depositsRes.error) {
    return { rules: [], error: "Kepatuhan setoran tidak dapat dimuat." };
  }

  const members = (membersRes.data ?? []) as {
    id: string;
    ic_name: string;
    username: string;
  }[];
  const deposits = (depositsRes.data ?? []) as {
    user_id: string;
    item_id: string;
    quantity: number;
    status: string;
    period_start: string;
  }[];

  const result: DepositComplianceRule[] = planned.map(({ rule, bounds }) => {
    const rows = deposits.filter(
      (row) => row.item_id === rule.item_id && row.period_start === bounds.start
    );

    const memberRows: DepositComplianceMember[] = members.map((member) => {
      let verified = 0;
      let pending = 0;

      for (const row of rows) {
        if (row.user_id !== member.id) continue;
        if (row.status === "diverifikasi") verified += Number(row.quantity ?? 0);
        else if (row.status === "menunggu") pending += Number(row.quantity ?? 0);
      }

      return {
        user_id: member.id,
        name: member.ic_name || member.username,
        username: member.username,
        verified,
        pending,
        met: verified >= rule.target_quantity,
      };
    });

    memberRows.sort((a, b) => {
      if (a.met !== b.met) return a.met ? 1 : -1;
      if (a.verified !== b.verified) return b.verified - a.verified;
      return a.name.localeCompare(b.name, "id");
    });

    return {
      rule_id: rule.id,
      item_id: rule.item_id,
      item_name: rule.item_name ?? "Barang",
      unit: rule.unit ?? "pcs",
      target_quantity: rule.target_quantity,
      period: rule.period,
      period_start: bounds.start,
      period_end: bounds.end,
      ended: bounds.end < today,
      total_members: memberRows.length,
      met_members: memberRows.filter((row) => row.met).length,
      members: memberRows,
    };
  });

  return { rules: result };
}

export async function listDepositsForReview(options: {
  status?: DepositStatus | "all";
  /** Saring status pembayaran; `hutang` dipakai opsi "Hutang". */
  payment?: OrderPaymentStatus | "all";
  page?: number;
  perPage?: number;
}): Promise<{
  items: Deposit[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 15;
  const from = (page - 1) * perPage;

  const buildQuery = (columns: string, withPayment: boolean) => {
    let query = supabase.from("deposits").select(columns, { count: "exact" as const });

    if (options.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    if (withPayment && options.payment && options.payment !== "all") {
      query = query.eq("payment_status", options.payment);
    }

    return query
      .order("created_at", { ascending: options.status === "menunggu" })
      .range(from, from + perPage - 1);
  };

  let result = await buildQuery(DEPOSIT_COLUMNS, true);

  if (result.error && isMissingPaymentColumn(result.error.message)) {
    result = (await buildQuery(
      DEPOSIT_COLUMNS_LEGACY,
      false
    )) as unknown as typeof result;
  }

  const { data, count, error } = result;

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Daftar setoran tidak dapat dimuat.",
    };
  }

  let rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeDeposit
  );
  rows = await attachDepositItems(rows, supabase);

  const userIds = [...new Set(rows.map((row) => row.user_id))];
  let memberMap = new Map<
    string,
    { ic_name: string; username: string; rank_name: string | null }
  >();

  if (userIds.length > 0) {
    const { data: members } = await supabase
      .from("active_member_directory")
      .select("id, ic_name, username, rank_name")
      .in("id", userIds);

    memberMap = new Map(
      (
        (members ?? []) as {
          id: string;
          ic_name: string;
          username: string;
          rank_name: string | null;
        }[]
      ).map((member) => [
        member.id,
        {
          ic_name: member.ic_name,
          username: member.username,
          rank_name: member.rank_name,
        },
      ])
    );
  }

  const withRequester = await withProofUrls(
    rows.map((row) => ({
      ...row,
      requester: memberMap.get(row.user_id) ?? null,
    }))
  );

  return {
    items: withRequester,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

export async function countDepositsByStatus(
  status: DepositStatus
): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("deposits")
    .select("id", { count: "exact", head: true })
    .eq("status", status);

  return count ?? 0;
}

/** Banyak setoran terverifikasi yang nilainya masih hutang. */
export async function countUnpaidDeposits(): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("deposits")
    .select("id", { count: "exact", head: true })
    .eq("status", "diverifikasi")
    .eq("payment_status", "hutang")
    .is("payroll_id", null);

  // Sebelum migrasi 0025, semua setoran terverifikasi dianggap belum dibayar.
  if (error) {
    return countDepositsByStatus("diverifikasi");
  }

  return count ?? 0;
}

export interface UnpaidDepositSummary {
  items: Deposit[];
  totalAmount: number;
  /** Anggota yang masih punya setoran belum dibayar. */
  memberCount: number;
  error?: string;
}

/**
 * Seluruh setoran terverifikasi yang belum dibayar, lengkap dengan data
 * anggota. Dipakai Ringkasan Keuangan untuk mengelompokkan utang kantor
 * per anggota dan menyediakan tombol pelunasan.
 */
export async function listUnpaidDeposits(
  limit = 300
): Promise<UnpaidDepositSummary> {
  const result = await listDepositsForReview({
    status: "diverifikasi",
    payment: "hutang",
    page: 1,
    perPage: limit,
  });

  if (result.error) {
    return { items: [], totalAmount: 0, memberCount: 0, error: result.error };
  }

  const items = result.items.filter(
    (row) => row.payment_status === "hutang" && !row.payroll_id
  );

  return {
    items,
    totalAmount: items.reduce((sum, row) => sum + row.value, 0),
    memberCount: new Set(items.map((row) => row.user_id)).size,
  };
}

export async function listEarnings(): Promise<{
  rows: EarningsRow[];
  error?: string;
}> {
  const supabase = await createClient();
  const FULL_COLUMNS =
    "user_id, ic_name, username, unpaid_amount, unpaid_putih, unpaid_kotor, unpaid_count, paid_amount, pending_count, debt_putih, debt_kotor, debt_count";
  const LEGACY_COLUMNS =
    "user_id, ic_name, username, unpaid_amount, unpaid_count, paid_amount, pending_count";

  const buildQuery = (columns: string) =>
    supabase
      .from("earnings_overview")
      .select(columns)
      .order("unpaid_amount", { ascending: false })
      .order("ic_name", { ascending: true });

  let result = await buildQuery(FULL_COLUMNS);

  // Database yang belum menjalankan migrasi 0055 belum punya kolom
  // pemisah mata uang dan sisa hutang.
  if (
    result.error &&
    /unpaid_putih|unpaid_kotor|debt_putih|debt_kotor|debt_count|does not exist/i.test(
      result.error.message ?? ""
    )
  ) {
    result = await buildQuery(LEGACY_COLUMNS);
  }

  const { data, error } = result;

  if (error) {
    return { rows: [], error: "Rekap pendapatan tidak dapat dimuat." };
  }

  return {
    rows: ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
      ...(row as unknown as EarningsRow),
      unpaid_amount: toNumber(row.unpaid_amount),
      unpaid_putih: toNumber(row.unpaid_putih),
      unpaid_kotor: toNumber(row.unpaid_kotor),
      paid_amount: toNumber(row.paid_amount),
      unpaid_count: Number(row.unpaid_count ?? 0),
      pending_count: Number(row.pending_count ?? 0),
      debt_putih: toNumber(row.debt_putih),
      debt_kotor: toNumber(row.debt_kotor),
      debt_count: Number(row.debt_count ?? 0),
    })),
  };
}

export async function getMyEarnings() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { unpaid: 0, paid: 0, pending: 0 };

  const { data } = await supabase
    .from("earnings_overview")
    .select("unpaid_amount, paid_amount, pending_count")
    .eq("user_id", user.id)
    .maybeSingle();

  return {
    unpaid: toNumber(data?.unpaid_amount),
    paid: toNumber(data?.paid_amount),
    pending: Number(data?.pending_count ?? 0),
  };
}

export async function listPayrolls(options?: {
  userId?: string;
  limit?: number;
}): Promise<{ items: Payroll[]; error?: string }> {
  const supabase = await createClient();
  const FULL_COLUMNS =
    "id, user_id, total_amount, deposit_count, paid_by, note, created_at, debt_offset_putih, debt_offset_kotor, debt_orders";
  const LEGACY_COLUMNS =
    "id, user_id, total_amount, deposit_count, paid_by, note, created_at";

  const buildQuery = (columns: string) => {
    let query = supabase
      .from("payrolls")
      .select(columns)
      .order("created_at", { ascending: false })
      .limit(options?.limit ?? 30);

    if (options?.userId) {
      query = query.eq("user_id", options.userId);
    }

    return query;
  };

  let result = await buildQuery(FULL_COLUMNS);

  // Sebelum migrasi 0055, payroll belum punya kolom potongan hutang.
  if (
    result.error &&
    /debt_offset|debt_orders|does not exist/i.test(result.error.message ?? "")
  ) {
    result = await buildQuery(LEGACY_COLUMNS);
  }

  const { data, error } = result;

  if (error) {
    return { items: [], error: "Riwayat pembayaran tidak dapat dimuat." };
  }

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as Payroll),
    total_amount: toNumber(row.total_amount),
    deposit_count: Number(row.deposit_count ?? 0),
    debt_offset_putih: toNumber(row.debt_offset_putih),
    debt_offset_kotor: toNumber(row.debt_offset_kotor),
    debt_orders: Array.isArray(row.debt_orders)
      ? (row.debt_orders as NonNullable<Payroll["debt_orders"]>)
      : [],
  }));

  const ids = [...new Set(rows.flatMap((row) => [row.user_id, row.paid_by]))].filter(
    Boolean
  ) as string[];

  let nameMap = new Map<string, { ic_name: string; username: string }>();
  if (ids.length > 0) {
    const { data: members } = await supabase
      .from("active_member_directory")
      .select("id, ic_name, username")
      .in("id", ids);

    nameMap = new Map(
      ((members ?? []) as { id: string; ic_name: string; username: string }[]).map(
        (member) => [member.id, { ic_name: member.ic_name, username: member.username }]
      )
    );
  }

  return {
    items: rows.map((row) => ({
      ...row,
      member_name: nameMap.get(row.user_id)?.ic_name ?? null,
      member_username: nameMap.get(row.user_id)?.username ?? null,
      payer_name: row.paid_by ? nameMap.get(row.paid_by)?.ic_name ?? null : null,
    })),
  };
}
