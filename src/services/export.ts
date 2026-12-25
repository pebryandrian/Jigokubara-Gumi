import "server-only";

import type { CsvColumn } from "@/lib/csv";
import type { ExportTable } from "@/lib/export-format";
import { getActivityActionLabel } from "@/constants/audit";
import { STOCK_UNIT_LABEL, priceUnitLabel } from "@/lib/stock";
import { orderDebtBreakdown } from "@/lib/debt";
import { payrollNetAmount } from "@/lib/payroll";
import { listCatalog } from "@/services/inventory";
import {
  listDepositsForReview,
  listMyDeposits,
  listPayrolls,
} from "@/services/deposits";
import {
  listMyOrders,
  listOrdersForReview,
} from "@/services/orders";
import {
  getTreasuryOverview,
  listTransactions,
} from "@/services/treasury";
import {
  CURRENCY_LABELS,
  DEPOSIT_STATUS_LABELS,
  ORDER_PAYMENT_LABELS,
  ORDER_STATUS_LABELS,
  STOCK_STATUS_LABELS,
  TREASURY_TYPE_LABELS,
  type ActivityLog,
  type Deposit,
  type ItemStock,
  type Order,
  type Payroll,
  type TreasuryAccountCode,
  type TreasuryTransaction,
  type TreasuryTransactionStatus,
  type TreasuryTransactionType,
  type DepositStatus,
  type OrderStatus,
} from "@/types";

export const EXPORT_DATASETS = [
  "transaksi",
  "withdraw",
  "setoran",
  "payroll",
  "stok",
  "audit",
] as const;

export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export function isExportDataset(value: string): value is ExportDataset {
  return (EXPORT_DATASETS as readonly string[]).includes(value);
}

const PAGE_SIZE = 500;
const MAX_PAGES = 40;

async function collectPages<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; totalPages: number }>
): Promise<T[]> {
  const rows: T[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await fetchPage(page);
    rows.push(...result.items);

    if (result.items.length === 0 || page >= result.totalPages) break;
  }

  return rows;
}

/** Waktu lokal WIB dengan format yang tetap urut bila diurutkan sebagai teks. */
function localDateTime(value: string | null | undefined): string {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function label<T extends string>(
  map: Record<string, string>,
  value: T | null | undefined
): string {
  if (!value) return "";
  return map[value] ?? value;
}

interface ExportMeta {
  baseName: string;
  title: string;
  sheetName: string;
}

function toTable<T>(
  meta: ExportMeta,
  columns: CsvColumn<T>[],
  rows: T[]
): ExportTable {
  return {
    ...meta,
    headers: columns.map((column) => column.label),
    rows: rows.map((row) => columns.map((column) => column.value(row))),
  };
}

// ------------------------------------------------------------
// Transaksi brankas
// ------------------------------------------------------------
export async function exportTransactions(filters: {
  accountCode?: TreasuryAccountCode | "all";
  type?: TreasuryTransactionType | "all";
  status?: TreasuryTransactionStatus | "all";
  from?: string;
  to?: string;
  createdBy?: string;
}): Promise<ExportTable> {
  const accounts = await getTreasuryOverview();
  const accountNames = new Map(
    accounts.accounts.map((account) => [account.id, account.name])
  );

  const rows = await collectPages<TreasuryTransaction>((page) =>
    listTransactions({
      ...filters,
      page,
      perPage: PAGE_SIZE,
    })
  );
  const columns: CsvColumn<TreasuryTransaction>[] = [
    { label: "Waktu", value: (row) => localDateTime(row.created_at) },
    {
      label: "Akun",
      value: (row) => accountNames.get(row.account_id) ?? "",
    },
    { label: "Jenis", value: (row) => label(TREASURY_TYPE_LABELS, row.type) },
    { label: "Status", value: (row) => row.status },
    { label: "Nominal", value: (row) => row.amount },
    { label: "Keterangan", value: (row) => row.description },
    { label: "Referensi", value: (row) => row.reference },
    { label: "Pembuat", value: (row) => row.creator_name },
    { label: "Penyetuju", value: (row) => row.decider_name },
    { label: "Diputuskan", value: (row) => localDateTime(row.decided_at) },
    { label: "Alasan penolakan", value: (row) => row.rejection_reason },
  ];

  return toTable(
    {
      baseName: "transaksi",
      title: "Transaksi Brankas",
      sheetName: "Transaksi",
    },
    columns,
    rows
  );
}

// ------------------------------------------------------------
// Withdraw / order
// ------------------------------------------------------------
export async function exportOrders(options: {
  scope: "all" | "own";
  userId: string;
  status?: OrderStatus | "all";
}): Promise<ExportTable> {
  const rows =
    options.scope === "all"
      ? await collectPages<Order>((page) =>
          listOrdersForReview({
            status: options.status,
            page,
            perPage: PAGE_SIZE,
          })
        )
      : (
          await listMyOrders({ status: options.status, limit: PAGE_SIZE })
        ).items;

  const columns: CsvColumn<Order>[] = [
    { label: "Waktu", value: (row) => localDateTime(row.created_at) },
    {
      label: "Pemohon",
      value: (row) => row.requester?.ic_name ?? (options.scope === "own" ? "Saya" : ""),
    },
    { label: "Username", value: (row) => row.requester?.username },
    { label: "Status", value: (row) => label(ORDER_STATUS_LABELS, row.status) },
    {
      label: "Pembayaran",
      value: (row) => label(ORDER_PAYMENT_LABELS, row.payment_status),
    },
    { label: "Total Uang Putih", value: (row) => row.total_bersih },
    { label: "Total Uang Merah", value: (row) => row.total_kotor },
    { label: "Dibayar Uang Putih", value: (row) => row.paid_bersih },
    { label: "Dibayar Uang Merah", value: (row) => row.paid_kotor },
    {
      label: "Sisa Hutang Putih",
      value: (row) => orderDebtBreakdown(row).bersih,
    },
    {
      label: "Sisa Hutang Merah",
      value: (row) => orderDebtBreakdown(row).kotor,
    },
    {
      label: "Barang",
      value: (row) =>
        (row.items ?? [])
          .map(
            (item) =>
              `${item.item_name} ${item.quantity} ${
                item.bundle_item_id ? "Paket" : STOCK_UNIT_LABEL
              }`
          )
          .join("; "),
    },
    { label: "Catatan", value: (row) => row.note },
    { label: "Diputuskan", value: (row) => localDateTime(row.decided_at) },
    { label: "Selesai", value: (row) => localDateTime(row.completed_at) },
    { label: "Alasan penolakan", value: (row) => row.rejection_reason },
  ];

  return toTable(
    {
      baseName: "withdraw",
      title: "Withdraw / Order",
      sheetName: "Withdraw",
    },
    columns,
    rows
  );
}

// ------------------------------------------------------------
// Setoran wajib
// ------------------------------------------------------------
export async function exportDeposits(options: {
  scope: "all" | "own";
  status?: DepositStatus | "all";
}): Promise<ExportTable> {
  const rows =
    options.scope === "all"
      ? await collectPages<Deposit>((page) =>
          listDepositsForReview({
            status: options.status,
            page,
            perPage: PAGE_SIZE,
          })
        )
      : (await listMyDeposits({ status: options.status, limit: PAGE_SIZE }))
          .items;

  const columns: CsvColumn<Deposit>[] = [
    { label: "Waktu", value: (row) => localDateTime(row.created_at) },
    {
      label: "Anggota",
      value: (row) => row.requester?.ic_name ?? (options.scope === "own" ? "Saya" : ""),
    },
    { label: "Username", value: (row) => row.requester?.username },
    { label: "Barang", value: (row) => row.item_name },
    { label: "Satuan jumlah", value: () => STOCK_UNIT_LABEL },
    { label: "Jumlah", value: (row) => row.quantity },
    { label: "Harga per", value: (row) => priceUnitLabel(row.unit) },
    { label: "Harga setor", value: (row) => row.unit_price },
    { label: "Nilai", value: (row) => row.value },
    {
      label: "Status",
      value: (row) => label(DEPOSIT_STATUS_LABELS, row.status),
    },
    {
      label: "Pembayaran",
      value: (row) => label(ORDER_PAYMENT_LABELS, row.payment_status),
    },
    { label: "Periode mulai", value: (row) => row.period_start },
    { label: "Periode akhir", value: (row) => row.period_end },
    { label: "Diverifikasi", value: (row) => localDateTime(row.verified_at) },
    { label: "Catatan", value: (row) => row.note },
    { label: "Alasan penolakan", value: (row) => row.rejection_reason },
  ];

  return toTable(
    {
      baseName: "setoran",
      title: "Setoran Wajib",
      sheetName: "Setoran Wajib",
    },
    columns,
    rows
  );
}

// ------------------------------------------------------------
// Payroll
// ------------------------------------------------------------
export async function exportPayroll(options: {
  scope: "all" | "own";
  userId: string;
}): Promise<ExportTable> {
  const { items } = await listPayrolls({
    userId: options.scope === "own" ? options.userId : undefined,
    limit: PAGE_SIZE,
  });

  const columns: CsvColumn<Payroll>[] = [
    { label: "Waktu bayar", value: (row) => localDateTime(row.created_at) },
    {
      label: "Anggota",
      value: (row) =>
        row.member_name ?? (options.scope === "own" ? "Saya" : ""),
    },
    { label: "Username", value: (row) => row.member_username },
    { label: "Jumlah setoran", value: (row) => row.deposit_count },
    { label: "Total pendapatan", value: (row) => row.total_amount },
    { label: "Potongan hutang putih", value: (row) => row.debt_offset_putih },
    { label: "Potongan hutang merah", value: (row) => row.debt_offset_kotor },
    { label: "Dibayar bersih", value: (row) => payrollNetAmount(row) },
    { label: "Dibayar oleh", value: (row) => row.payer_name },
    { label: "Catatan", value: (row) => row.note },
  ];

  return toTable(
    {
      baseName: "payroll",
      title: "Rekap Pendapatan",
      sheetName: "Payroll",
    },
    columns,
    items
  );
}

// ------------------------------------------------------------
// Stok brankas
// ------------------------------------------------------------
export async function exportStock(filters: {
  search?: string;
  categoryId?: string;
}): Promise<ExportTable> {
  const rows = await collectPages<ItemStock>((page) =>
    listCatalog({
      search: filters.search,
      categoryId: filters.categoryId,
      includeInactive: true,
      excludeBundles: true,
      page,
      perPage: PAGE_SIZE,
    })
  );

  const columns: CsvColumn<ItemStock>[] = [
    { label: "Nama barang", value: (row) => row.name },
    { label: "Kategori", value: (row) => row.category_name },
    { label: "Sub-kategori", value: (row) => row.subcategory },
    { label: "Satuan harga", value: (row) => priceUnitLabel(row.unit) },
    { label: "Isi paket", value: (row) => row.pack_contents },
    { label: "Pcs per satuan harga", value: (row) => row.pack_size },
    { label: "Stok fisik (Pcs)", value: (row) => row.physical_stock },
    { label: "Dicadangkan (Pcs)", value: (row) => row.reserved_stock },
    { label: "Stok tersedia (Pcs)", value: (row) => row.available_stock },
    {
      label: "Status",
      value: (row) => label(STOCK_STATUS_LABELS, row.stock_status),
    },
    { label: "Batas minimum (Pcs)", value: (row) => row.min_stock },
    { label: "Harga jual", value: (row) => row.sell_price },
    { label: "Harga jual kotor", value: (row) => row.sell_price_kotor },
    { label: "Harga setor", value: (row) => row.deposit_price },
    { label: "Mata uang", value: (row) => CURRENCY_LABELS[row.currency] },
    { label: "Nilai stok", value: (row) => row.stock_value },
    { label: "Aktif", value: (row) => (row.is_active ? "Ya" : "Tidak") },
  ];

  return toTable(
    {
      baseName: "stok-brankas",
      title: "Stok Brankas",
      sheetName: "Stok Brankas",
    },
    columns,
    rows
  );
}

// ------------------------------------------------------------
// Audit log
// ------------------------------------------------------------
export async function exportAuditLog(
  fetchPage: (page: number) => Promise<{ items: ActivityLog[]; totalPages: number }>
): Promise<ExportTable> {
  const rows = await collectPages<ActivityLog>(fetchPage);

  const columns: CsvColumn<ActivityLog>[] = [
    { label: "Waktu", value: (row) => localDateTime(row.created_at) },
    { label: "Aksi", value: (row) => getActivityActionLabel(row.action) },
    { label: "Kode aksi", value: (row) => row.action },
    { label: "Entitas", value: (row) => row.entity },
    { label: "ID entitas", value: (row) => row.entity_id },
    {
      label: "Pelaku",
      value: (row) => row.actor?.ic_name ?? (row.actor_id ? row.actor_id : ""),
    },
    { label: "Username", value: (row) => row.actor?.username },
    {
      label: "Sebelum",
      value: (row) => (row.before ? JSON.stringify(row.before) : ""),
    },
    {
      label: "Sesudah",
      value: (row) => (row.after ? JSON.stringify(row.after) : ""),
    },
  ];

  return toTable(
    {
      baseName: "audit-log",
      title: "Audit Log",
      sheetName: "Audit Log",
    },
    columns,
    rows
  );
}
