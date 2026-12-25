import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Banknote,
  Clock3,
  HandCoins,
  Scale,
  Users,
  Wallet,
} from "lucide-react";
import { requireAnyPermission } from "@/lib/permissions";
import {
  listUnpaidDeposits,
  type UnpaidDepositSummary,
} from "@/services/deposits";
import {
  listWithdrawDebts,
  withdrawDebtValue,
  type WithdrawDebtSummary,
} from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { FinanceTrends } from "@/components/insights/finance-trends";
import { getActivityTrend, getTreasuryTrend } from "@/services/insights";
import { DepositSettleAction } from "@/components/deposits/deposit-settle-action";
import { WithdrawSettleAction } from "@/components/orders/withdraw-settle-action";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterForm } from "@/components/ui/filter-form";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, getInitials } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { orderDebtBreakdown } from "@/lib/debt";
import { staggerStyle } from "@/lib/stagger";
import type { Deposit, Order } from "@/types";

export const metadata: Metadata = { title: "Ringkasan Keuangan" };

/**
 * Satu anggota dilihat dari dua arah sekaligus:
 *   depositTotal — kantor belum membayar setoran anggota
 *   debtTotal    — anggota belum melunasi withdraw
 *   pendingTotal — withdraw hutang yang belum disetujui (belum jadi hutang)
 */
interface MemberLedger {
  user_id: string;
  name: string;
  username: string;
  deposits: Deposit[];
  depositTotal: number;
  debts: Order[];
  debtBersih: number;
  debtKotor: number;
  debtTotal: number;
  pending: Order[];
  pendingTotal: number;
}

function buildLedger(
  deposits: Deposit[],
  debts: Order[],
  pending: Order[]
): MemberLedger[] {
  const map = new Map<string, MemberLedger>();

  function entry(
    userId: string,
    name?: string | null,
    username?: string | null
  ): MemberLedger {
    let row = map.get(userId);

    if (!row) {
      row = {
        user_id: userId,
        name: name || "Anggota",
        username: username || "—",
        deposits: [],
        depositTotal: 0,
        debts: [],
        debtBersih: 0,
        debtKotor: 0,
        debtTotal: 0,
        pending: [],
        pendingTotal: 0,
      };
      map.set(userId, row);
    }

    return row;
  }

  for (const deposit of deposits) {
    const row = entry(
      deposit.user_id,
      deposit.requester?.ic_name,
      deposit.requester?.username
    );
    row.deposits.push(deposit);
    row.depositTotal += deposit.value;
  }

  for (const order of debts) {
    const row = entry(
      order.user_id,
      order.requester?.ic_name,
      order.requester?.username
    );
    const debt = orderDebtBreakdown(order);
    row.debts.push(order);
    row.debtBersih += debt.bersih;
    row.debtKotor += debt.kotor;
    row.debtTotal += debt.total;
  }

  for (const order of pending) {
    const row = entry(
      order.user_id,
      order.requester?.ic_name,
      order.requester?.username
    );
    row.pending.push(order);
    row.pendingTotal += withdrawDebtValue(order);
  }

  return [...map.values()];
}

/** Rincian barang pada satu order hutang. */
function DebtItems({ order }: { order: Order }) {
  if ((order.items ?? []).length === 0) return null;

  return (
    <ul className="mt-2 space-y-1 border-t border-border/50 pt-2">
      {(order.items ?? []).map((item) => (
        <li
          key={item.id}
          className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ItemThumb
              imagePath={item.item_image}
              size="sm"
              className="size-6 shrink-0"
            />
            <span className="truncate">
              {item.quantity} {item.item_name}
            </span>
          </span>
          <Money
            value={item.subtotal}
            className="shrink-0 text-[10px] text-muted-foreground"
            mutedClassName="text-[10px]"
          />
        </li>
      ))}
    </ul>
  );
}

function DebtRow({
  order,
  pending,
  showMember = true,
}: {
  order: Order;
  pending?: boolean;
  showMember?: boolean;
}) {
  const requesterName = order.requester?.ic_name ?? "Anggota tidak dikenal";
  const debt = orderDebtBreakdown(order);
  const paidTotal = (order.paid_bersih ?? 0) + (order.paid_kotor ?? 0);
  const kotor = pending ? (order.total_kotor ?? 0) : debt.kotor;
  const bersih = pending ? (order.total_bersih ?? 0) : debt.bersih;

  return (
    <li className="rounded-md border border-border/60 bg-background/25 px-3 py-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          {showMember ? (
            <Avatar className="size-8 shrink-0 border border-gold/20">
              <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                {getInitials(requesterName)}
              </AvatarFallback>
            </Avatar>
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {showMember ? (
                <p className="truncate text-xs font-medium text-foreground">
                  {requesterName}
                </p>
              ) : null}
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
              {showMember ? `@${order.requester?.username ?? "—"} · ` : null}
              {formatDateTime(order.created_at)} · #
              {order.id.slice(0, 8).toUpperCase()}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <div className="text-right">
            <p className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
              {pending ? "Nilai" : "Sisa hutang"}
            </p>
            <Money
              value={bersih}
              className={`text-sm font-semibold ${
                pending ? "text-muted-foreground" : "text-status-rejected"
              }`}
            />
            {kotor > 0 ? (
              <p className="flex items-center justify-end gap-1 text-xs text-rose-300">
                <Money
                  value={kotor}
                  className="text-xs text-rose-300"
                  mutedClassName="text-xs"
                />
                Merah
              </p>
            ) : null}
            {!pending && paidTotal > 0 ? (
              <p className="text-xs text-muted-foreground">
                Dipotong{" "}
                <Money
                  value={paidTotal}
                  className="text-xs text-muted-foreground"
                  mutedClassName="text-xs"
                />
              </p>
            ) : null}
          </div>
          {pending ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Clock3 className="size-3.5" />
              Menunggu
            </span>
          ) : (
            <WithdrawSettleAction
              orderId={order.id}
              requesterName={requesterName}
              amount={debt.total}
              paidAmount={paidTotal}
            />
          )}
        </div>
      </div>

      <DebtItems order={order} />
    </li>
  );
}

const SORT_OPTIONS = [
  { value: "nama", label: "Nama A–Z" },
  { value: "terbesar", label: "Hutang terbesar" },
];

interface PageProps {
  searchParams: Promise<{ q?: string; urut?: string }>;
}

export default async function RingkasanKeuanganPage({ searchParams }: PageProps) {
  const current = await requireAnyPermission([
    "orders.review",
    "deposits.review",
  ]);
  const params = await searchParams;

  const term = (params.q ?? "").trim();
  const sort = params.urut === "terbesar" ? "terbesar" : "nama";

  const canReviewOrders =
    current.isOyabun || current.permissions.includes("orders.review");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");
  const canReadTreasury =
    current.isOyabun || current.permissions.includes("treasury.read");

  const [unpaid, debts, treasuryTrend, activityTrend] = await Promise.all([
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
          totalBersih: 0,
          totalKotor: 0,
          count: 0,
          pending: [],
          pendingCount: 0,
          pendingAmount: 0,
        }),
    canReadTreasury ? getTreasuryTrend() : Promise.resolve(null),
    getActivityTrend(),
  ]);

  const ledger = buildLedger(unpaid.items, debts.items, debts.pending);

  const lower = term.toLowerCase();
  const visible = ledger
    .filter(
      (row) =>
        !lower ||
        row.name.toLowerCase().includes(lower) ||
        row.username.toLowerCase().includes(lower)
    )
    .sort((a, b) => {
      if (sort === "terbesar") {
        const totalA = a.depositTotal + a.debtTotal;
        const totalB = b.depositTotal + b.debtTotal;
        if (totalA !== totalB) return totalB - totalA;
      }
      return a.name.localeCompare(b.name, "id");
    });

  const withDeposits = visible.filter((row) => row.deposits.length > 0);
  const withDebts = visible.filter(
    (row) => row.debts.length > 0 || row.pending.length > 0
  );

  const net = unpaid.totalAmount - debts.totalAmount;

  const stats = [
    {
      label: "Kantor belum bayar",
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
      hint:
        debts.totalKotor > 0
          ? `${debts.count} order · ${debts.totalBersih.toLocaleString(
              "id-ID"
            )} putih + ${debts.totalKotor.toLocaleString("id-ID")} merah`
          : `${debts.count} order disetujui/selesai`,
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
      hint:
        debts.pendingCount > 0
          ? `${debts.pendingCount} withdraw hutang belum disetujui`
          : "Withdraw hutang yang belum disetujui",
    },
  ];

  const hasFilter = Boolean(term) || sort !== "nama";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Keuangan Anggota"
        title="Ringkasan Keuangan"
        description="Siapa yang belum dibayar kantor, dan siapa yang masih berhutang withdraw."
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
        {stats.map((stat, index) => (
          <Card
            key={stat.label}
            style={staggerStyle(index)}
            className="surface-panel stat-panel hover-lift stagger-item border-gold/12"
          >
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
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {stat.hint}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <FinanceTrends treasury={treasuryTrend} activity={activityTrend} />

      <Card className="surface-panel border-gold/15">
        <CardHeader className="gap-3">
          <div className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <Users className="size-4 text-gold" />
              </span>
              <div>
                <CardTitle className="text-sm">Rekap Hutang per Anggota</CardTitle>
                <p className="text-[10px] text-muted-foreground">
                  Dua arah sekaligus: kewajiban kantor dan kewajiban anggota.
                </p>
              </div>
            </div>
          </div>

          <FilterForm
            action="/ringkasan-keuangan"
            resetHref="/ringkasan-keuangan"
            showReset={hasFilter}
            fields={[
              {
                kind: "search",
                name: "q",
                label: "Cari anggota",
                placeholder: "Nama IC atau username",
                defaultValue: term,
              },
              {
                kind: "select",
                name: "urut",
                label: "Urutkan",
                defaultValue: sort,
                omit: ["nama"],
                options: SORT_OPTIONS,
              },
            ]}
          />
        </CardHeader>
        <CardContent>
          {visible.length === 0 ? (
            <EmptyState
              icon={Users}
              compact
              title={
                term
                  ? "Tidak ada anggota yang cocok"
                  : "Belum ada hutang tercatat"
              }
              description={
                term
                  ? "Coba kata kunci lain atau reset pencarian."
                  : "Hutang muncul setelah setoran diverifikasi atau withdraw hutang disetujui."
              }
            />
          ) : (
            <ul className="space-y-2">
              {visible.map((member) => {
                const isSelf = member.user_id === current.user.id;
                const netMember = member.depositTotal - member.debtTotal;

                return (
                  <li
                    key={member.user_id}
                    className="rounded-md border border-border/60 bg-background/25 px-3 py-2.5"
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="size-8 shrink-0 border border-gold/20">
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
                          <p className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                            <span>@{member.username}</span>
                            {member.pending.length > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded border border-status-pending/30 bg-status-pending/10 px-1 py-px text-[9px] text-status-pending">
                                <Clock3 className="size-2.5" />
                                {member.pending.length} menunggu ACC
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 sm:gap-4">
                        <div className="text-right">
                          <p className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                            Kantor belum bayar
                          </p>
                          <Money
                            value={member.depositTotal}
                            className={`text-sm font-semibold ${
                              member.depositTotal > 0
                                ? "text-gold"
                                : "text-muted-foreground"
                            }`}
                          />
                          <p className="text-[9px] text-muted-foreground">
                            {member.deposits.length} setoran
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                            Hutang withdraw
                          </p>
                          <Money
                            value={member.debtTotal}
                            className={`text-sm font-semibold ${
                              member.debtTotal > 0
                                ? "text-status-rejected"
                                : "text-muted-foreground"
                            }`}
                          />
                          <p className="text-[9px] text-muted-foreground">
                            {member.debtTotal > 0 && member.debtKotor > 0
                              ? `${member.debtBersih.toLocaleString(
                                  "id-ID"
                                )} putih · ${member.debtKotor.toLocaleString(
                                  "id-ID"
                                )} merah`
                              : `${member.debts.length} order`}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                            Selisih
                          </p>
                          <Money
                            value={netMember}
                            className={`text-sm font-semibold ${
                              netMember >= 0
                                ? "text-status-approved"
                                : "text-status-rejected"
                            }`}
                          />
                          <p className="text-[9px] text-muted-foreground">
                            {netMember >= 0 ? "kantor berutang" : "anggota berutang"}
                          </p>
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
        <CardContent className="flex items-start gap-3 p-4">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
            <Scale className="size-4 text-gold" />
          </span>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Posisi bersih hanya informasi. Pendapatan dan pelunasan hutang
            tetap dicatat terpisah.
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
            ) : withDeposits.length === 0 ? (
              <EmptyState
                icon={HandCoins}
                compact
                title={
                  term
                    ? "Tidak ada setoran belum dibayar pada anggota ini"
                    : "Semua setoran sudah dibayar"
                }
              />
            ) : (
              <ul className="space-y-2">
                {withDeposits.map((member) => {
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
                              value={member.depositTotal}
                              className="text-sm font-semibold text-gold"
                            />
                          </div>
                          <DepositSettleAction
                            depositIds={member.deposits.map((row) => row.id)}
                            memberName={member.name}
                            totalValue={member.depositTotal}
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
                  Withdraw yang sudah diserahkan tetapi belum dibayar anggota,
                  dikelompokkan per anggota.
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
            ) : withDebts.length === 0 ? (
              <EmptyState
                icon={Wallet}
                compact
                title={
                  term
                    ? "Tidak ada hutang withdraw pada anggota ini"
                    : "Tidak ada hutang withdraw"
                }
              />
            ) : (
              <ul className="space-y-3">
                {withDebts.map((member) => (
                  <li key={member.user_id}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar className="size-7 border border-status-rejected/20">
                          <AvatarFallback className="bg-status-rejected/10 text-[10px] font-semibold text-status-rejected">
                            {getInitials(member.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground">
                            {member.name}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            @{member.username} · {member.debts.length} order
                            {member.pending.length > 0
                              ? ` · ${member.pending.length} menunggu`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-right">
                        <div>
                          <p className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                            Total hutang
                          </p>
                          <Money
                            value={member.debtTotal}
                            className="text-sm font-semibold text-status-rejected"
                          />
                        </div>
                        {member.pendingTotal > 0 ? (
                          <div>
                            <p className="text-[9px] tracking-[0.14em] text-muted-foreground uppercase">
                              Menunggu ACC
                            </p>
                            <Money
                              value={member.pendingTotal}
                              className="text-sm font-semibold text-status-pending"
                            />
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <ul className="space-y-2">
                      {member.debts.map((order) => (
                        <DebtRow key={order.id} order={order} showMember={false} />
                      ))}
                      {member.pending.map((order) => (
                        <DebtRow
                          key={order.id}
                          order={order}
                          pending
                          showMember={false}
                        />
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
