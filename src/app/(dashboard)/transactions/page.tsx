import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowLeftRight,
  Receipt,
  Zap,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { parseDateParam } from "@/lib/dates";
import {
  getTreasuryOverview,
  listTransactions,
  listTreasuryCreators,
} from "@/services/treasury";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { TransactionDialog } from "@/components/treasury/transaction-dialog";
import { WithdrawalActions } from "@/components/treasury/withdrawal-actions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterForm } from "@/components/ui/filter-form";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportButton } from "@/components/ui/export-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/utils";
import {
  TREASURY_TYPE_LABELS,
  type TreasuryAccountCode,
  type TreasuryTransactionStatus,
  type TreasuryTransactionType,
} from "@/types";

export const metadata: Metadata = { title: "Transaksi" };

const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Semua jenis" },
  { value: "masuk", label: "Pemasukan" },
  { value: "setoran", label: "Setoran" },
  { value: "keluar", label: "Pengeluaran" },
  { value: "penarikan", label: "Penarikan" },
];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Semua status" },
  { value: "menunggu", label: "Menunggu" },
  { value: "disetujui", label: "Disetujui" },
  { value: "ditolak", label: "Ditolak" },
];

const TYPES: TreasuryTransactionType[] = [
  "masuk",
  "keluar",
  "setoran",
  "penarikan",
];

const STATUSES: TreasuryTransactionStatus[] = [
  "menunggu",
  "disetujui",
  "ditolak",
];

interface TransactionsPageProps {
  searchParams: Promise<{
    akun?: string;
    jenis?: string;
    status?: string;
    dari?: string;
    sampai?: string;
    pembuat?: string;
    page?: string;
  }>;
}

function buildUrl(params: {
  akun?: string;
  jenis?: string;
  status?: string;
  dari?: string;
  sampai?: string;
  pembuat?: string;
  page?: number;
}) {
  const search = new URLSearchParams();
  if (params.akun && params.akun !== "all") search.set("akun", params.akun);
  if (params.jenis && params.jenis !== "all") search.set("jenis", params.jenis);
  if (params.status && params.status !== "all") search.set("status", params.status);
  if (params.dari) search.set("dari", params.dari);
  if (params.sampai) search.set("sampai", params.sampai);
  if (params.pembuat) search.set("pembuat", params.pembuat);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/transactions?${query}` : "/transactions";
}

export default async function TransactionsPage({
  searchParams,
}: TransactionsPageProps) {
  const current = await requirePermission("treasury.read");
  const params = await searchParams;

  const accountCode = ["putih", "merah"].includes(params.akun ?? "")
    ? (params.akun as TreasuryAccountCode)
    : "all";
  const type = TYPES.includes(params.jenis as TreasuryTransactionType)
    ? (params.jenis as TreasuryTransactionType)
    : "all";
  const status = STATUSES.includes(params.status as TreasuryTransactionStatus)
    ? (params.status as TreasuryTransactionStatus)
    : "all";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const dari = parseDateParam(params.dari);
  const sampai = parseDateParam(params.sampai);
  const pembuat = params.pembuat?.trim() || undefined;

  const canWrite =
    current.isOyabun || current.permissions.includes("treasury.write");

  const [overview, creators, result] = await Promise.all([
    getTreasuryOverview(),
    listTreasuryCreators(),
    listTransactions({
      accountCode,
      type,
      status,
      from: dari,
      to: sampai,
      createdBy: pembuat,
      page,
      perPage: 20,
    }),
  ]);

  const hasFilters =
    accountCode !== "all" ||
    type !== "all" ||
    status !== "all" ||
    Boolean(dari) ||
    Boolean(sampai) ||
    Boolean(pembuat);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Buku Besar"
        title="Transaksi"
        description="Pemasukan, pengeluaran, setoran, dan penarikan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {overview.accounts.map((account) => (
              <Badge
                key={account.id}
                variant="outline"
                className="gap-1.5 border-gold/25 bg-gold/5 px-2.5 py-1 text-xs text-muted-foreground"
              >
                <span className="text-gold">{account.name}</span>
                <Money value={account.balance} className="font-semibold text-foreground" />
              </Badge>
            ))}
            {canWrite ? (
              <TransactionDialog
                accounts={overview.accounts}
                trigger={
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                  >
                    <Receipt className="size-4" />
                    Catat Transaksi
                  </Button>
                }
              />
            ) : null}
            <ExportButton
              dataset="transaksi"
              params={{
                akun: accountCode,
                jenis: type,
                status,
                dari,
                sampai,
                pembuat,
              }}
            />
          </div>
        }
      />

      <Card className="surface-panel border-gold/15">
        <CardContent className="space-y-4">
          <FilterForm
            action="/transactions"
            resetHref="/transactions"
            showReset={hasFilters}
            fields={[
              {
                kind: "select",
                name: "akun",
                label: "Filter akun",
                defaultValue: accountCode,
                omit: ["all"],
                options: [
                  { value: "all", label: "Semua akun" },
                  ...overview.accounts.map((account) => ({
                    value: account.code,
                    label: account.name,
                  })),
                ],
              },
              {
                kind: "select",
                name: "jenis",
                label: "Filter jenis",
                defaultValue: type,
                omit: ["all"],
                options: TYPE_OPTIONS,
              },
              {
                kind: "select",
                name: "status",
                label: "Filter status",
                defaultValue: status,
                omit: ["all"],
                options: STATUS_OPTIONS,
              },
              {
                kind: "date",
                name: "dari",
                label: "Tanggal mulai",
                defaultValue: dari ?? "",
              },
              {
                kind: "date",
                name: "sampai",
                label: "Tanggal akhir",
                defaultValue: sampai ?? "",
              },
              {
                kind: "select",
                name: "pembuat",
                label: "Filter pembuat",
                defaultValue: pembuat ?? "",
                omit: [""],
                options: [
                  { value: "", label: "Semua pembuat" },
                  ...creators.map((creator) => ({
                    value: creator.id,
                    label: creator.name,
                  })),
                ],
              },
            ]}
          />

          {result.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {result.error}
            </div>
          ) : result.items.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title={hasFilters ? "Tidak ada transaksi yang cocok" : "Belum ada transaksi"}
              description={
                hasFilters ? "Coba ubah filter." : undefined
              }
            />
          ) : (
            <>
              <div className="table-shell hidden overflow-x-auto md:block">
                <table className="w-full caption-bottom text-xs">
                  <thead>
                    <tr className="border-b border-border/70">
                      {[
                        "Waktu",
                        "Akun",
                        "Jenis",
                        "Keterangan",
                        "Nominal",
                        "Status",
                        "Pelaku",
                        "",
                      ].map((head) => (
                        <th
                          key={head}
                          className={`h-9 px-2 text-left align-middle font-medium tracking-wide text-muted-foreground ${
                            head === "Nominal" ? "text-right" : ""
                          }`}
                        >
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((trx) => {
                      const isIn = trx.type === "masuk" || trx.type === "setoran";
                      const canDecide =
                        current.isOyabun &&
                        trx.type === "penarikan" &&
                        trx.status === "menunggu";

                      return (
                        <tr
                          key={trx.id}
                          className="border-b border-border/50 align-middle"
                        >
                          <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground">
                            {formatDateTime(trx.created_at)}
                          </td>
                          <td className="px-2 py-2.5 whitespace-nowrap text-foreground">
                            {trx.account_name ?? "—"}
                          </td>
                          <td className="px-2 py-2.5 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              {isIn ? (
                                <ArrowUpRight className="size-3 text-status-approved" />
                              ) : (
                                <ArrowDownRight className="size-3 text-status-rejected" />
                              )}
                              {TREASURY_TYPE_LABELS[trx.type]}
                            </span>
                          </td>
                          <td className="max-w-[240px] px-2 py-2.5">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-foreground">
                                {trx.description}
                              </p>
                              {trx.order_id ? (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 gap-1 border-gold/40 bg-gold/12 px-1.5 py-0 text-[9px] font-semibold tracking-wide text-gold uppercase"
                                  title="Dicatat otomatis saat pembayaran withdraw selesai"
                                >
                                  <Zap className="size-2.5" />
                                  Otomatis
                                </Badge>
                              ) : null}
                            </div>
                            {trx.reference ? (
                              <p className="truncate text-xs text-muted-foreground">
                                Ref: {trx.reference}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-2 py-2.5 text-right whitespace-nowrap">
                            <span
                              className={`tnum font-semibold ${
                                isIn ? "text-status-approved" : "text-status-rejected"
                              }`}
                            >
                              {isIn ? "+" : "-"}
                              <Money value={trx.amount} />
                            </span>
                          </td>
                          <td className="px-2 py-2.5">
                            <StatusBadge status={trx.status} />
                            {trx.rejection_reason ? (
                              <p className="mt-1 max-w-[180px] text-xs text-muted-foreground">
                                {trx.rejection_reason}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground">
                            {trx.creator_name ?? "—"}
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            {canDecide ? (
                              <div className="flex justify-end">
                                <WithdrawalActions
                                  transactionId={trx.id}
                                  amount={trx.amount}
                                  accountName={trx.account_name ?? "brankas"}
                                  canDecide
                                  isOwner={false}
                                />
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 md:hidden">
                {result.items.map((trx) => {
                  const isIn = trx.type === "masuk" || trx.type === "setoran";
                  const canDecide =
                    current.isOyabun &&
                    trx.type === "penarikan" &&
                    trx.status === "menunggu";

                  return (
                    <div
                      key={trx.id}
                      className="rounded-lg border border-border/70 bg-background/25 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {trx.description}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {TREASURY_TYPE_LABELS[trx.type]} · {trx.account_name} ·{" "}
                            {formatDateTime(trx.created_at)}
                          </p>
                        </div>
                        <span
                          className={`tnum shrink-0 text-sm font-semibold ${
                            isIn ? "text-status-approved" : "text-status-rejected"
                          }`}
                        >
                          {isIn ? "+" : "-"}
                          <Money value={trx.amount} />
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <StatusBadge status={trx.status} />
                        <span className="text-xs text-muted-foreground">
                          {trx.creator_name ?? "—"}
                        </span>
                      </div>
                      {trx.rejection_reason ? (
                        <p className="mt-2 text-xs leading-relaxed text-status-rejected">
                          {trx.rejection_reason}
                        </p>
                      ) : null}
                      {canDecide ? (
                        <div className="mt-3 flex justify-end border-t border-border/60 pt-2.5">
                          <WithdrawalActions
                            transactionId={trx.id}
                            amount={trx.amount}
                            accountName={trx.account_name ?? "brankas"}
                            canDecide
                            isOwner={false}
                          />
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  Total{" "}
                  <span className="tnum font-medium text-foreground">
                    {result.total}
                  </span>{" "}
                  transaksi
                </p>
                <Pagination
                  page={result.page}
                  totalPages={result.totalPages}
                  makeHref={(target) =>
                    buildUrl({
                      akun: accountCode,
                      jenis: type,
                      status,
                      dari,
                      sampai,
                      pembuat,
                      page: target,
                    })
                  }
                  label="transaksi"
                />
              </div>
            </>
          )}

          <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">
            Saldo hanya berubah dari transaksi berstatus disetujui.{" "}
            <Link href="/treasury" className="text-gold/90 hover:underline">
              Kembali ke brankas
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
