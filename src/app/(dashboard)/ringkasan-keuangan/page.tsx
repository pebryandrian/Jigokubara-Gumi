import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Banknote,
  Clock3,
  HandCoins,
  Scale,
  Wallet,
} from "lucide-react";
import { requireAnyPermission } from "@/lib/permissions";
import {
  listUnpaidDeposits,
  type UnpaidDepositSummary,
} from "@/services/deposits";
import { listWithdrawDebts, type WithdrawDebtSummary } from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { DepositSettleAction } from "@/components/deposits/deposit-settle-action";
import { WithdrawSettleAction } from "@/components/orders/withdraw-settle-action";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, getInitials } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import type { Deposit, Order } from "@/types";

export const metadata: Metadata = { title: "Ringkasan Keuangan" };

interface MemberDebt {
  user_id: string;
  name: string;
  username: string;
  deposits: Deposit[];
  total: number;
}

/** Kelompokkan setoran belum dibayar per anggota. */
function groupByMember(rows: Deposit[]): MemberDebt[] {
  const groups = new Map<string, MemberDebt>();

  for (const row of rows) {
    const existing = groups.get(row.user_id);
    if (existing) {
      existing.deposits.push(row);
      existing.total += row.value;
    } else {
      groups.set(row.user_id, {
        user_id: row.user_id,
        name: row.requester?.ic_name ?? "Anggota",
        username: row.requester?.username ?? "—",
        deposits: [row],
        total: row.value,
      });
    }
  }

  return [...groups.values()].sort((a, b) => b.total - a.total);
}

function DebtRow({ order, pending }: { order: Order; pending?: boolean }) {
  const requesterName = order.requester?.ic_name ?? "Anggota tidak dikenal";

  return (
    <li className="rounded-md border border-border/60 bg-background/25 px-3 py-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          <Avatar className="size-8 shrink-0 border border-gold/20">
            <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
              {getInitials(requesterName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-xs font-medium text-foreground">
                {requesterName}
              </p>
              <StatusBadge status={order.status} />
              <Badge
                variant="outline"
                className={
                  pending
                    ? "border-border/70 text-[9px] text-muted-foreground"
                    : "border-status-pending/35 bg-status-pending/10 text-[9px] text-status-pending"
                }
              >
                {pending ? "Belum jadi hutang" : "Hutang"}
              </Badge>
            </div>
            <p className="text-[10px] text-muted-foreground">
              @{order.requester?.username ?? "—"} ·{" "}
              {formatDateTime(order.created_at)} · #
              {order.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <div className="text-right">
            <p className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
              {pending ? "Nilai" : "Hutang"}
            </p>
            <Money
              value={order.total_bersih}
              className={`text-sm font-semibold ${
                pending ? "text-muted-foreground" : "text-status-rejected"
              }`}
            />
          </div>
          {pending ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <Clock3 className="size-3.5" />
              Menunggu
            </span>
          ) : (
            <WithdrawSettleAction
              orderId={order.id}
              requesterName={requesterName}
              amount={order.total_bersih}
            />
          )}
        </div>
      </div>

      <ul className="mt-2 space-y-1 border-t border-border/50 pt-2">
        {(order.items ?? []).map((item) => (
          <li
            key={item.id}
            className="flex items-center gap-2 text-[10px] text-muted-foreground"
          >
            <ItemThumb
              imagePath={item.item_image}
              size="sm"
              className="size-6 shrink-0"
            />
            <span className="truncate">
              {item.quantity} {item.item_name}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default async function RingkasanKeuanganPage() {
  const current = await requireAnyPermission([
    "orders.review",
    "deposits.review",
  ]);

  const canReviewOrders =
    current.isOyabun || current.permissions.includes("orders.review");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");

  const [unpaid, debts] = await Promise.all([
    canReviewDeposits
      ? listUnpaidDeposits()
      : Promise.resolve<UnpaidDepositSummary>({
          items: [],
          totalAmount: 0,
          memberCount: 0,
        }),
    canReviewOrders
      ? listWithdrawDebts()
      : Promise.resolve<WithdrawDebtSummary>({
          items: [],
          totalAmount: 0,
          count: 0,
          pending: [],
          pendingCount: 0,
        }),
  ]);

  const members = groupByMember(unpaid.items);
  const net = unpaid.totalAmount - debts.totalAmount;

  const stats = [
    {
      label: "Setoran belum dibayar",
      value: unpaid.totalAmount,
      money: true,
      tone: "text-gold",
      icon: HandCoins,
      hint: `${unpaid.items.length} setoran · ${unpaid.memberCount} anggota`,
    },
    {
      label: "Hutang withdraw",
      value: debts.totalAmount,
      money: true,
      tone: "text-status-rejected",
      icon: Wallet,
      hint: `${debts.count} order disetujui/selesai`,
    },
    {
      label: "Posisi bersih",
      value: net,
      money: true,
      tone: net >= 0 ? "text-status-approved" : "text-status-rejected",
      icon: Scale,
      hint: "Setoran belum dibayar dikurangi hutang withdraw",
    },
    {
      label: "Menunggu keputusan",
      value: debts.pendingCount,
      money: false,
      tone: "text-status-pending",
      icon: Clock3,
      hint: "Withdraw hutang yang belum disetujui",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Keuangan Anggota"
        title="Ringkasan Keuangan"
        description="Setoran yang belum dibayar kantor dan hutang withdraw anggota."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/payroll">
                <Banknote className="size-3.5 text-gold" />
                Pendapatan
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/persetujuan?tab=withdraw&sub=hutang">
                <Wallet className="size-3.5 text-gold" />
                Hutang Withdraw
              </Link>
            </Button>
          </div>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="surface-panel border-gold/12">
            <CardContent className="space-y-1.5 p-4">
              <p className="flex items-center gap-1.5 text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                <stat.icon className={`size-3.5 ${stat.tone}`} />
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
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                {stat.hint}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <Card className="surface-panel border-gold/15">
        <CardContent className="flex items-start gap-3 p-4">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
            <Scale className="size-4 text-gold" />
          </span>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Posisi bersih hanya informasi. Pembayaran pendapatan dan pelunasan
            hutang withdraw tetap dicatat terpisah — memotong hutang dari
            pendapatan dilakukan di luar sistem.
          </p>
        </CardContent>
      </Card>

      {canReviewDeposits ? (
        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <HandCoins className="size-4 text-gold" />
              </span>
              <div>
                <CardTitle className="text-sm">Setoran Belum Dibayar</CardTitle>
                <p className="text-[10px] text-muted-foreground">
                  Dikelompokkan per anggota. Tandai lunas bila uangnya sudah
                  diserahkan.
                </p>
              </div>
            </div>
            <Button asChild variant="ghost" size="sm" className="h-7 text-[11px]">
              <Link
                href="/persetujuan?tab=setoran&sub=hutang"
                className="gap-1 text-gold/90"
              >
                Antrean
                <ArrowUpRight className="size-3" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {unpaid.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {unpaid.error}
              </div>
            ) : members.length === 0 ? (
              <EmptyState
                icon={HandCoins}
                compact
                title="Semua setoran sudah dibayar"
              />
            ) : (
              <ul className="space-y-2">
                {members.map((member) => {
                  const isSelf = member.user_id === current.user.id;

                  return (
                    <li
                      key={member.user_id}
                      className="rounded-md border border-border/60 bg-background/25 px-3 py-2.5"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar className="size-8 border border-gold/20">
                            <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                              {getInitials(member.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {member.name}
                              {isSelf ? (
                                <span className="ml-1.5 text-[9px] tracking-wide text-gold uppercase">
                                  kamu
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              @{member.username} · {member.deposits.length}{" "}
                              setoran
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                          <div className="text-right">
                            <p className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                              Belum dibayar
                            </p>
                            <Money
                              value={member.total}
                              className="text-sm font-semibold text-gold"
                            />
                          </div>
                          <DepositSettleAction
                            depositIds={member.deposits.map((row) => row.id)}
                            memberName={member.name}
                            totalValue={member.total}
                            isSelf={isSelf}
                          />
                        </div>
                      </div>

                      <ul className="mt-2 space-y-1 border-t border-border/50 pt-2">
                        {member.deposits.slice(0, 4).map((row) => (
                          <li
                            key={row.id}
                            className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"
                          >
                            <span className="truncate">
                              {row.quantity} {STOCK_UNIT_LABEL}{" "}
                              {row.item_name ?? "Barang"}
                            </span>
                            <Money
                              value={row.value}
                              className="shrink-0 text-[10px] text-muted-foreground"
                              mutedClassName="text-[10px]"
                            />
                          </li>
                        ))}
                        {member.deposits.length > 4 ? (
                          <li className="text-[10px] text-muted-foreground">
                            +{member.deposits.length - 4} setoran lain
                          </li>
                        ) : null}
                      </ul>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {canReviewOrders ? (
        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-status-rejected/25 bg-status-rejected/10">
                <Wallet className="size-4 text-status-rejected" />
              </span>
              <div>
                <CardTitle className="text-sm">Hutang Withdraw</CardTitle>
                <p className="text-[10px] text-muted-foreground">
                  Withdraw yang sudah diserahkan tetapi belum dibayar anggota.
                </p>
              </div>
            </div>
            {debts.pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="border-status-pending/30 bg-status-pending/10 text-[9px] text-status-pending"
              >
                {debts.pendingCount} menunggu
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent>
            {debts.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {debts.error}
              </div>
            ) : debts.items.length === 0 && debts.pending.length === 0 ? (
              <EmptyState
                icon={Wallet}
                compact
                title="Tidak ada hutang withdraw"
              />
            ) : (
              <ul className="space-y-2">
                {debts.items.map((order) => (
                  <DebtRow key={order.id} order={order} />
                ))}
                {debts.pending.map((order) => (
                  <DebtRow key={order.id} order={order} pending />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
