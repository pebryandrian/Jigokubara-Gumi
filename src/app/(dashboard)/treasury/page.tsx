import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  BanknoteArrowDown,
  Clock3,
  Landmark,
  PlusCircle,
  Receipt,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import {
  getTreasuryOverview,
  listPendingWithdrawals,
  listTransactions,
} from "@/services/treasury";
import { PageHeader } from "@/components/layout/page-header";
import { TransactionDialog } from "@/components/treasury/transaction-dialog";
import { WithdrawalDialog } from "@/components/treasury/withdrawal-dialog";
import { WithdrawalActions } from "@/components/treasury/withdrawal-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/utils";
import {
  TREASURY_ACCOUNT_LABELS,
  TREASURY_TYPE_LABELS,
  type TreasuryAccountCode,
} from "@/types";

export const metadata: Metadata = { title: "Brankas Uang" };

const ACCOUNT_TONE: Record<TreasuryAccountCode, string> = {
  putih: "from-emerald-400/10",
  merah: "from-rose-400/10",
};

export default async function TreasuryPage() {
  const current = await requirePermission("treasury.read");

  const canWrite =
    current.isOyabun || current.permissions.includes("treasury.write");

  const [{ accounts, error }, recent, pending] = await Promise.all([
    getTreasuryOverview(),
    listTransactions({ page: 1, perPage: 8 }),
    listPendingWithdrawals(6),
  ]);

  const totalPending = accounts.reduce(
    (sum, account) => sum + account.pending_count,
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Treasury"
        title="Brankas Uang"
        description="Dua saldo terpisah — Uang Putih dan Uang Merah. Saldo dihitung dari transaksi yang sudah disetujui."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canWrite ? (
              <TransactionDialog
                accounts={accounts}
                trigger={
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                  >
                    <PlusCircle className="size-3.5" />
                    Catat Transaksi
                  </Button>
                }
              />
            ) : null}
            <WithdrawalDialog
              accounts={accounts}
              trigger={
                <Button size="sm" variant="outline" className="h-8 gap-1.5">
                  <BanknoteArrowDown className="size-3.5 text-gold" />
                  Ajukan Penarikan
                </Button>
              }
            />
          </div>
        }
      />

      {error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {accounts.map((account) => (
          <Card
            key={account.id}
            className="surface-panel relative overflow-hidden border-gold/15"
          >
            <div
              className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${
                ACCOUNT_TONE[account.code] ?? "from-gold/5"
              } to-transparent`}
            />
            <CardHeader className="relative flex flex-row items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                  <Landmark className="size-4 text-gold" />
                </span>
                <div>
                  <CardTitle className="text-sm">
                    {account.name || TREASURY_ACCOUNT_LABELS[account.code]}
                  </CardTitle>
                  <p className="text-[10px] text-muted-foreground">
                    {account.description ?? "Saldo brankas"}
                  </p>
                </div>
              </div>
              {account.pending_count > 0 ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-status-pending/30 bg-status-pending/10 text-[9px] text-status-pending"
                >
                  <Clock3 className="size-3" />
                  {account.pending_count} menunggu
                </Badge>
              ) : null}
            </CardHeader>
            <CardContent className="relative space-y-3">
              <div>
                <p className="text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                  Saldo tercatat
                </p>
                <Money
                  value={account.balance}
                  className="text-3xl font-semibold text-foreground"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-3 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <ArrowUpRight className="size-3.5 text-status-approved" />
                  <span className="text-muted-foreground">Masuk</span>
                  <Money
                    value={account.total_masuk}
                    className="ml-auto font-medium text-status-approved"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <ArrowDownRight className="size-3.5 text-status-rejected" />
                  <span className="text-muted-foreground">Keluar</span>
                  <Money
                    value={account.total_keluar}
                    className="ml-auto font-medium text-status-rejected"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {pending.items.length > 0 ? (
        <Card className="surface-panel border-status-pending/25">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-status-pending/25 bg-status-pending/10">
                <Clock3 className="size-4 text-status-pending" />
              </span>
              <div>
                <CardTitle className="text-sm">Penarikan Menunggu</CardTitle>
                <p className="text-[10px] text-muted-foreground">
                  {current.isOyabun
                    ? "Saldo baru berkurang setelah kamu menyetujui."
                    : "Menunggu persetujuan Oyabun. Saldo belum berubah."}
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="border-status-pending/30 bg-status-pending/10 text-[10px] text-status-pending"
            >
              {totalPending}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2">
            {pending.items.map((trx) => (
              <div
                key={trx.id}
                className="flex flex-col gap-2 rounded-md border border-border/60 bg-background/25 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">
                      <Money value={trx.amount} />
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {trx.account_name} · {formatDateTime(trx.created_at)}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {trx.description}
                    {trx.creator_name ? ` · oleh ${trx.creator_name}` : ""}
                  </p>
                </div>
                <WithdrawalActions
                  transactionId={trx.id}
                  amount={trx.amount}
                  accountName={trx.account_name ?? "brankas"}
                  canDecide={current.isOyabun}
                  isOwner={trx.created_by === current.user.id}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card className="surface-panel border-gold/15">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <Receipt className="size-4 text-gold" />
            </span>
            <div>
              <CardTitle className="text-sm">Transaksi Terbaru</CardTitle>
              <p className="text-[10px] text-muted-foreground">
                Delapan transaksi terakhir lintas akun
              </p>
            </div>
          </div>
          <Button asChild variant="ghost" size="sm" className="h-7 text-[11px]">
            <Link href="/transactions" className="gap-1 text-gold/90">
              Lihat semua
              <ArrowUpRight className="size-3" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {recent.items.length === 0 ? (
            <EmptyState
              icon={Receipt}
              compact
              title="Belum ada transaksi"
              description="Catat pemasukan atau setoran pertama untuk mulai mengisi saldo brankas."
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {recent.items.map((trx) => {
                const isIn = trx.type === "masuk" || trx.type === "setoran";
                return (
                  <li
                    key={trx.id}
                    className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full border ${
                        isIn
                          ? "border-status-approved/25 bg-status-approved/10 text-status-approved"
                          : "border-status-rejected/25 bg-status-rejected/10 text-status-rejected"
                      }`}
                    >
                      {isIn ? (
                        <ArrowUpRight className="size-3.5" />
                      ) : (
                        <ArrowDownRight className="size-3.5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {trx.description}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {TREASURY_TYPE_LABELS[trx.type]} · {trx.account_name} ·{" "}
                        {formatDateTime(trx.created_at)}
                        {trx.creator_name ? ` · ${trx.creator_name}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`tnum text-sm font-semibold ${
                          isIn ? "text-status-approved" : "text-status-rejected"
                        }`}
                      >
                        {isIn ? "+" : "-"}
                        <Money value={trx.amount} />
                      </span>
                      <div className="mt-0.5">
                        <StatusBadge status={trx.status} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
