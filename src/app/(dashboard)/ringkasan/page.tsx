import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Banknote,
  Clock3,
  HandCoins,
  Receipt,
  Scale,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import {
  getMyEarnings,
  listMyDeposits,
  listPayrolls,
} from "@/services/deposits";
import { getMyWithdrawDebt } from "@/services/orders";
import { listMyNotifications } from "@/services/notifications";
import { PageHeader } from "@/components/layout/page-header";
import { NotificationsCard } from "@/components/notifications/notifications-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { formatDateTime } from "@/lib/utils";
import { orderDebtBreakdown } from "@/lib/debt";
import { payrollDebtOffset, payrollNetAmount } from "@/lib/payroll";
import {
  DEPOSIT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  type Deposit,
} from "@/types";

export const metadata: Metadata = { title: "Ringkasan Saya" };

function depositPaid(deposit: Deposit): boolean {
  return Boolean(deposit.payroll_id) || deposit.payment_status === "lunas";
}

export default async function MySummaryPage() {
  await requireActiveMember();

  const [earnings, deposits, debt, payrolls, notifications] = await Promise.all([
    getMyEarnings(),
    listMyDeposits({ limit: 12 }),
    getMyWithdrawDebt(),
    listPayrolls({ limit: 8 }).then((result) => result.items),
    listMyNotifications(),
  ]);

  const net = earnings.unpaid - debt.amount;
  const recentDeposits = deposits.items.slice(0, 8);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ruang Anggota"
        title="Ringkasan Saya"
        description="Hasil setoran, pembayaran, dan hutang withdraw milikmu sendiri."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/deposits">
                <HandCoins className="size-4 text-gold" />
                Setoran Wajib
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/payroll">
                <Banknote className="size-4 text-gold" />
                Pendapatan
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/order?tab=riwayat">
                <ShoppingBag className="size-4 text-gold" />
                Riwayat Order
              </Link>
            </Button>
          </div>
        }
      />

      <NotificationsCard
        items={notifications.items}
        unread={notifications.unread}
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Pendapatan belum dibayar",
            value: earnings.unpaid,
            money: true,
            tone: "text-gold",
            icon: TrendingUp,
            hint: "Setoran terverifikasi yang belum dibayar kantor.",
          },
          {
            label: "Sudah dibayar",
            value: earnings.paid,
            money: true,
            tone: "text-status-approved",
            icon: Banknote,
            hint: "Nilai setoran yang sudah dilunasi lewat Payroll.",
          },
          {
            label: "Setoran menunggu",
            value: earnings.pending,
            money: false,
            tone: "text-status-pending",
            icon: Clock3,
            hint: "Setoran yang belum diverifikasi Waka.",
          },
          {
            label: "Hutang withdraw",
            value: debt.amount,
            money: true,
            tone: "text-status-rejected",
            icon: Wallet,
            hint: "Withdraw hutangmu yang sudah disetujui dan belum lunas.",
          },
        ].map((stat) => (
          <Card key={stat.label} className="surface-panel stat-panel border-gold/12">
            <CardContent className="space-y-1.5 p-4">
              <p className="flex items-center gap-1.5 text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                <stat.icon className={`size-4 ${stat.tone}`} />
                {stat.label}
              </p>
              {stat.money ? (
                <Money
                  value={stat.value}
                  className={`text-2xl font-semibold ${stat.tone}`}
                />
              ) : (
                <p className={`tnum text-2xl font-semibold ${stat.tone}`}>
                  {stat.value}
                </p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                {stat.hint}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <Card className="surface-panel border-gold/15">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex size-9 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <Scale className="size-4 text-gold" />
            </span>
            <div>
              <p className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
                Saldo bersih
              </p>
              <p className="text-xs text-muted-foreground">
                Pendapatan belum dibayar dikurangi hutang withdraw.
              </p>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <Money
              value={net}
              className={`text-2xl font-semibold ${
                net >= 0 ? "text-status-approved" : "text-status-rejected"
              }`}
            />
            <p className="text-xs text-muted-foreground">
              Informasi saja — potong hutang otomatis dilakukan saat pendapatan
              dibayar.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <ArrowDownToLine className="size-4 text-gold" />
              </span>
              <CardTitle className="text-sm">Setoran Terakhir</CardTitle>
            </div>
            <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
              <Link href="/deposits" className="gap-1 text-gold/90">
                Semua
                <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {deposits.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {deposits.error}
              </div>
            ) : recentDeposits.length === 0 ? (
              <EmptyState icon={Receipt} compact title="Belum ada setoran" />
            ) : (
              <ul className="divide-y divide-border/60">
                {recentDeposits.map((deposit) => {
                  const paid = depositPaid(deposit);
                  return (
                    <li key={deposit.id} className="py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <ItemThumb
                            imagePath={deposit.item_image}
                            size="sm"
                            className="mt-0.5 size-8 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {deposit.quantity} {deposit.unit ?? "pcs"}{" "}
                              {deposit.item_name ?? "Barang"}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatDateTime(deposit.created_at)}
                              {deposit.status === "diverifikasi"
                                ? paid
                                  ? " · lunas"
                                  : " · hutang"
                                : ""}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <Money
                            value={deposit.value}
                            className="text-sm font-semibold text-gold"
                          />
                          <div className="mt-0.5">
                            <StatusBadge
                              status={deposit.status}
                              label={DEPOSIT_STATUS_LABELS[deposit.status]}
                            />
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-status-rejected/25 bg-status-rejected/10">
                <Wallet className="size-4 text-status-rejected" />
              </span>
              <CardTitle className="text-sm">Hutang Withdraw</CardTitle>
            </div>
            {debt.pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="border-status-pending/30 bg-status-pending/10 text-xs text-status-pending"
              >
                {debt.pendingCount} menunggu
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent>
            {debt.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {debt.error}
              </div>
            ) : debt.items.length === 0 ? (
              <EmptyState
                icon={Wallet}
                compact
                title="Tidak ada hutang withdraw"
                description={
                  debt.pendingCount > 0
                    ? "Ada withdraw hutang yang masih menunggu persetujuan."
                    : undefined
                }
              />
            ) : (
              <ul className="space-y-2">
                {debt.items.map((order) => {
                  const debt = orderDebtBreakdown(order);
                  const paidTotal =
                    (order.paid_bersih ?? 0) + (order.paid_kotor ?? 0);

                  return (
                    <li
                      key={order.id}
                      className="rounded-md border border-border/60 bg-background/25 px-3 py-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            {(order.items ?? [])
                              .map((item) => `${item.quantity} ${item.item_name}`)
                              .join(", ") || "Withdraw"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(order.created_at)} · #
                            {order.id.slice(0, 8).toUpperCase()}
                          </p>
                          {paidTotal > 0 ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Sudah dipotong{" "}
                              <Money
                                value={paidTotal}
                                className="text-xs text-muted-foreground"
                                mutedClassName="text-xs"
                              />
                            </p>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-right">
                          <Money
                            value={debt.bersih}
                            className="text-sm font-semibold text-status-rejected"
                          />
                          {debt.kotor > 0 ? (
                            <p className="flex items-center justify-end gap-1 text-xs text-rose-300">
                              <Money
                                value={debt.kotor}
                                className="text-xs text-rose-300"
                                mutedClassName="text-xs"
                              />
                              Merah
                            </p>
                          ) : null}
                          <div className="mt-0.5">
                            <StatusBadge
                              status={order.status}
                              label={ORDER_STATUS_LABELS[order.status]}
                            />
                          </div>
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

      <Card className="surface-panel border-gold/15">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <Receipt className="size-4 text-gold" />
            </span>
            <CardTitle className="text-sm">Pembayaran Pendapatan</CardTitle>
          </div>
          <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
            <Link href="/payroll" className="gap-1 text-gold/90">
              Lihat
              <ArrowUpRight className="size-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {payrolls.length === 0 ? (
            <EmptyState
              icon={Receipt}
              compact
              title="Belum ada pembayaran diterima"
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {payrolls.map((payroll) => {
                const offset = payrollDebtOffset(payroll);

                return (
                  <li
                    key={payroll.id}
                    className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">
                        {payroll.deposit_count} setoran dibayar
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(payroll.created_at)}
                        {payroll.payer_name ? ` · oleh ${payroll.payer_name}` : ""}
                      </p>
                      {payroll.note ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {payroll.note}
                        </p>
                      ) : null}
                      {offset > 0 ? (
                        <p className="mt-0.5 text-xs text-status-pending">
                          Termasuk potongan hutang{" "}
                          <Money
                            value={offset}
                            className="text-xs font-medium text-status-pending"
                            mutedClassName="text-xs"
                          />
                        </p>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <Money
                        value={payrollNetAmount(payroll)}
                        className="text-sm font-semibold text-status-approved"
                      />
                      {offset > 0 ? (
                        <p className="text-[11px] text-muted-foreground">
                          dibayar bersih
                        </p>
                      ) : null}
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
