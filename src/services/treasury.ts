import "server-only";

import { createClient } from "@/lib/supabase/server";
import { endOfDayWib, parseDateParam, startOfDayWib } from "@/lib/dates";
import type {
  TreasuryAccount,
  TreasuryAccountCode,
  TreasuryTransaction,
  TreasuryTransactionStatus,
  TreasuryTransactionType,
} from "@/types";

export interface TransactionListResult {
  items: TreasuryTransaction[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}


export async function getTreasuryOverview(): Promise<{
  accounts: TreasuryAccount[];
  error?: string;
}> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("treasury_overview")
    .select(
      "id, code, name, description, sort_order, balance, total_masuk, total_keluar, pending_count"
    )
    .order("sort_order", { ascending: true });

  if (error) {
    return { accounts: [], error: "Saldo brankas tidak dapat dimuat." };
  }

  const accounts = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as TreasuryAccount),
    balance: toNumber(row.balance),
    total_masuk: toNumber(row.total_masuk),
    total_keluar: toNumber(row.total_keluar),
    pending_count: Number(row.pending_count ?? 0),
  }));

  return { accounts };
}

export async function listTransactions(options: {
  accountCode?: TreasuryAccountCode | "all";
  type?: TreasuryTransactionType | "all";
  status?: TreasuryTransactionStatus | "all";
  /** Awal rentang tanggal (YYYY-MM-DD, WIB), inklusif. */
  from?: string;
  /** Akhir rentang tanggal (YYYY-MM-DD, WIB), inklusif. */
  to?: string;
  /** ID anggota pembuat transaksi. */
  createdBy?: string;
  page?: number;
  perPage?: number;
}): Promise<TransactionListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 20;
  const fromOffset = (page - 1) * perPage;

  const accounts = await getTreasuryOverview();
  const accountMap = new Map(
    accounts.accounts.map((account) => [account.id, account])
  );

  const baseColumns =
    "id, account_id, type, status, amount, description, reference, created_by, decided_by, decided_at, rejection_reason, created_at, updated_at";

  // `order_id` baru ada setelah migrasi 0046; kolom cadangan menjaga buku besar
  // tetap terbaca sebelum migrasi dijalankan.
  function buildQuery(columns: string) {
    let q = supabase
      .from("treasury_transactions")
      .select(columns, { count: "exact" });

    if (options.accountCode && options.accountCode !== "all") {
      const account = accounts.accounts.find(
        (row) => row.code === options.accountCode
      );
      if (account) q = q.eq("account_id", account.id);
    }

    if (options.type && options.type !== "all") {
      q = q.eq("type", options.type);
    }

    if (options.status && options.status !== "all") {
      q = q.eq("status", options.status);
    }

    const from = parseDateParam(options.from);
    const to = parseDateParam(options.to);
    if (from) q = q.gte("created_at", startOfDayWib(from));
    if (to) q = q.lte("created_at", endOfDayWib(to));
    if (options.createdBy) q = q.eq("created_by", options.createdBy);

    return q.order("created_at", { ascending: false }).range(
      fromOffset,
      fromOffset + perPage - 1
    );
  }

  if (
    options.accountCode &&
    options.accountCode !== "all" &&
    !accounts.accounts.some((row) => row.code === options.accountCode)
  ) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
    };
  }

  let { data, count, error } = await buildQuery(`${baseColumns}, order_id`);

  if (error && error.code === "42703") {
    ({ data, count, error } = await buildQuery(baseColumns));
  }

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Riwayat transaksi tidak dapat dimuat.",
    };
  }

  const rows = (((data ?? []) as unknown) as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as TreasuryTransaction),
    amount: toNumber(row.amount),
    order_id: (row.order_id as string | null) ?? null,
    account_code: accountMap.get(String(row.account_id))?.code ?? null,
    account_name: accountMap.get(String(row.account_id))?.name ?? null,
  }));

  const actorIds = [
    ...new Set(
      rows
        .flatMap((row) => [row.created_by, row.decided_by])
        .filter(Boolean) as string[]
    ),
  ];

  let names = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("active_member_directory")
      .select("id, ic_name, username")
      .in("id", actorIds);

    names = new Map(
      ((profiles ?? []) as { id: string; ic_name: string; username: string }[]).map(
        (profile) => [profile.id, profile.ic_name || profile.username]
      )
    );
  }

  return {
    items: rows.map((row) => ({
      ...row,
      creator_name: row.created_by ? names.get(row.created_by) ?? null : null,
      decider_name: row.decided_by ? names.get(row.decided_by) ?? null : null,
    })),
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

/**
 * Pilihan "pembuat" untuk filter riwayat transaksi.
 * Memakai direktori anggota aktif karena kolomnya tidak sensitif; transaksi
 * yang dibuat akun nonaktif tetap tampil di riwayat, hanya tidak bisa dipilih
 * sebagai filter.
 */
export async function listTreasuryCreators(): Promise<
  { id: string; name: string }[]
> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("active_member_directory")
    .select("id, ic_name, username")
    .order("ic_name", { ascending: true });

  if (error || !data) return [];

  return (
    data as { id: string; ic_name: string; username: string }[]
  ).map((row) => ({
    id: row.id,
    name: row.ic_name || row.username,
  }));
}

export async function listPendingWithdrawals(limit = 20) {
  const result = await listTransactions({
    type: "penarikan",
    status: "menunggu",
    page: 1,
    perPage: limit,
  });

  return result;
}

export async function countPendingWithdrawals() {
  const supabase = await createClient();
  const { count } = await supabase
    .from("treasury_transactions")
    .select("id", { count: "exact", head: true })
    .eq("type", "penarikan")
    .eq("status", "menunggu");

  return count ?? 0;
}

export async function getTreasuryTotals() {
  const { accounts } = await getTreasuryOverview();

  return {
    putih: accounts.find((account) => account.code === "putih")?.balance ?? 0,
    merah: accounts.find((account) => account.code === "merah")?.balance ?? 0,
    pending: accounts.reduce((sum, account) => sum + account.pending_count, 0),
  };
}
