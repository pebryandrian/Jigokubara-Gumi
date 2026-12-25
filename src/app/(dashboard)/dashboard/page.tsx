import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  CalendarDays,
  Hammer,
  HandCoins,
  LockKeyhole,
  PackageX,
  Receipt,
  ScrollText,
  ShoppingBag,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { countProfilesByStatus } from "@/services/profiles";
import { getActivityLogs } from "@/services/audit";
import { countOrdersByStatus } from "@/services/orders";
import { getTreasuryTotals, listTransactions } from "@/services/treasury";
import { getLatestAnnouncements } from "@/services/announcements";
import {
  getCatalogSummary,
  listLowStockItems,
} from "@/services/inventory";
import {
  countDepositsByStatus,
  getMyDepositProgress,
  getMyEarnings,
} from "@/services/deposits";
import { getActivityTrend, getTreasuryTrend } from "@/services/insights";
import { getActivityActionLabel } from "@/constants/audit";
import { formatDate, formatDateTime, getInitials, formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { staggerStyle } from "@/lib/stagger";
import { PageHeader } from "@/components/layout/page-header";
import { GoldDivider } from "@/components/layout/gold-divider";
import { DepositReminderCard } from "@/components/deposits/deposit-reminder-card";
import { FinanceTrends } from "@/components/insights/finance-trends";
import { StockBadge } from "@/components/inventory/stock-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/ui/money";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  TREASURY_TYPE_LABELS,
  type ActivityLog,
} from "@/types";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const current = await requireActiveMember();

  const canReadAudit =
    current.isOyabun || current.permissions.includes("audit.read");
  const canReviewOrders =
    current.isOyabun || current.permissions.includes("orders.review");
  const canReadTreasury =
    current.isOyabun || current.permissions.includes("treasury.read");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");
  const canReadInventory =
    current.isOyabun || current.permissions.includes("inventory.read");
  const canViewTrends = canReviewOrders || canReviewDeposits;

  /**
   * Semua widget dimuat dalam satu gelombang. Sebelumnya tiap widget
   * menunggu widget sebelumnya, sehingga satu halaman menempuh belasan
   * perjalanan bolak-balik ke database secara berurutan.
   */
  const [
    activeCount,
    pendingCount,
    pendingOrders,
    treasury,
    pendingDeposits,
    myEarnings,
    announcements,
    catalogSummary,
    lowStockItems,
    recentTransactions,
    recentLogs,
    depositProgress,
    treasuryTrend,
    activityTrend,
  ] = await Promise.all([
    countProfilesByStatus("active"),
    current.isOyabun ? countProfilesByStatus("pending") : Promise.resolve(null),
    canReviewOrders ? countOrdersByStatus("menunggu") : Promise.resolve(null),
    canReadTreasury ? getTreasuryTotals() : Promise.resolve(null),
    canReviewDeposits
      ? countDepositsByStatus("menunggu")
      : Promise.resolve(null),
    getMyEarnings(),
    getLatestAnnouncements(3),
    canReadInventory ? getCatalogSummary() : Promise.resolve(null),
    canReadInventory ? listLowStockItems(5) : Promise.resolve([]),
    canReadTreasury
      ? listTransactions({ page: 1, perPage: 4 })
      : Promise.resolve({
          items: [],
          total: 0,
          page: 1,
          perPage: 4,
          totalPages: 1,
        }),
    canReadAudit
      ? getActivityLogs(1, { perPage: 4 }).then((result) => result.items)
      : Promise.resolve([] as ActivityLog[]),
    getMyDepositProgress(),
    canReadTreasury ? getTreasuryTrend() : Promise.resolve(null),
    canViewTrends ? getActivityTrend() : Promise.resolve(null),
  ]);

  const displayName = current.profile.ic_name || current.profile.username;
  const today = formatDate(new Date(), { dateStyle: "full" });

  const quickLinks = [
    { href: "/order", label: "Deposit/Withdraw", icon: ShoppingBag },
    { href: "/crafting", label: "Crafting", icon: Hammer },
    { href: "/deposits", label: "Lapor setoran", icon: HandCoins },
  ];

  if (current.isOyabun || current.permissions.includes("orders.review")) {
    quickLinks.push({
      href: "/persetujuan?tab=withdraw",
      label: "Tinjau withdraw",
      icon: BadgeCheck,
    });
    quickLinks.push({
      href: "/persetujuan?tab=crafting",
      label: "Tinjau crafting",
      icon: BadgeCheck,
    });
  }
  if (current.isOyabun || current.permissions.includes("deposits.review")) {
    quickLinks.push({
      href: "/persetujuan?tab=setoran",
      label: "Verifikasi setoran",
      icon: BadgeCheck,
    });
  }
  if (current.isOyabun) {
    quickLinks.push({
      href: "/organization",
      label: "Kelola anggota",
      icon: Users,
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ruang Kerja"
        title={`Selamat datang, ${displayName}`}
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[11px] tracking-[0.18em] text-gold uppercase"
          >
            <CalendarDays className="size-3.5" />
            {today}
          </Badge>
        }
      />

      {current.isOyabun && pendingCount && pendingCount > 0 ? (
        <Link
          href="/organization"
          className="group flex flex-col gap-3 rounded-lg border border-status-pending/30 bg-status-pending/8 px-4 py-3 transition-colors hover:bg-status-pending/12 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-8 items-center justify-center rounded-full border border-status-pending/30 bg-status-pending/10">
              <UserPlus className="size-4 text-status-pending" />
            </span>
            <div>
              <p className="text-sm font-medium text-foreground">
                {pendingCount} pendaftaran menunggu persetujuan
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-status-pending">
            Buka Organisasi
            <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </span>
        </Link>
      ) : null}

      <section
        className="surface-panel stat-panel stagger-item relative overflow-hidden rounded-xl p-6 sm:p-8"
        style={staggerStyle(0)}
      >
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.05]" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_90%_at_100%_0%,rgba(124,58,237,0.22),transparent_65%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_80%_at_0%_100%,rgba(224,188,71,0.09),transparent_65%)]" />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 size-12 rounded-tl-xl border-t border-l border-gold/45"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-0 size-12 rounded-br-xl border-r border-b border-gold/45"
        />

        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <Avatar className="size-14 border border-gold/30 shadow-[0_0_0_4px_rgba(224,188,71,0.06),0_12px_28px_-12px_rgba(0,0,0,0.8)]">
              <AvatarFallback className="bg-gold/10 text-lg font-semibold text-gold">
                {getInitials(displayName)}
              </AvatarFallback>
            </Avatar>
            <div className="space-y-1.5">
              {/* Nama sudah tampil di judul halaman; di sini cukup identitas
                  pendukung agar tidak ada dua baris besar yang sama. */}
              <p className="font-heading text-[11px] tracking-[0.28em] text-gold uppercase">
                {current.profile.rank?.name ?? "Anggota"} · Jigokubara-Gumi
              </p>
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  @{current.profile.username}
                </span>
                <StatusBadge status={current.profile.status} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {quickLinks.map((link) => (
              <Button
                key={link.href}
                asChild
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-gold/25 bg-background/30 text-xs hover:border-gold/45"
              >
                <Link href={link.href}>
                  <link.icon className="size-4 text-gold" />
                  {link.label}
                </Link>
              </Button>
            ))}
          </div>
        </div>

        <GoldDivider className="relative my-6" />

        <div className="relative grid gap-4 sm:grid-cols-3 sm:gap-0">
          <div className="sm:pr-6">
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Anggota aktif
            </p>
            <p className="mt-1 text-2xl font-semibold tnum text-foreground">
              {activeCount ?? "—"}
            </p>
          </div>
          <div className="sm:border-l sm:border-gold/10 sm:px-6">
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Pendaftaran menunggu
            </p>
            <p className="mt-1 text-2xl font-semibold tnum text-foreground">
              {pendingCount ?? "—"}
            </p>
          </div>
          <div className="sm:border-l sm:border-gold/10 sm:pl-6">
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Status akun
            </p>
            <p className="mt-2">
              <StatusBadge status="active" label="Aktif & terverifikasi" />
            </p>
          </div>
        </div>
      </section>

      <DepositReminderCard
        progress={depositProgress.progress}
        className="stagger-item"
        style={staggerStyle(1)}
      />

      <section className="grid gap-4 md:grid-cols-2">
        {[
          {
            label: "Uang Putih",
            tone: "from-emerald-400/10",
            value: treasury?.putih ?? null,
          },
          {
            label: "Uang Merah",
            tone: "from-rose-400/10",
            value: treasury?.merah ?? null,
          },
        ].map((account, index) => (
          <Card
            key={account.label}
            style={staggerStyle(2 + index)}
            className="surface-panel stat-panel hover-lift stagger-item relative overflow-hidden border-gold/15"
          >
            <div
              className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${account.tone} to-transparent`}
            />
            <CardHeader className="relative flex flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                  <Wallet className="size-4 text-gold" />
                </span>
                <div>
                  <CardTitle className="text-sm">{account.label}</CardTitle>
                </div>
              </div>
              {treasury ? (
                <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                  <Link href="/treasury" className="gap-1 text-gold/90">
                    Brankas
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </Button>
              ) : (
                <Badge
                  variant="outline"
                  className="border-border/70 text-[11px] tracking-[0.16em] text-muted-foreground uppercase"
                >
                  Tanpa akses
                </Badge>
              )}
            </CardHeader>
            <CardContent className="relative space-y-1">
              <p className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
                Saldo tercatat
              </p>
              <Money
                value={account.value}
                mutedClassName="text-base"
                className="text-2xl font-semibold text-foreground"
              />
            </CardContent>
          </Card>
        ))}
      </section>

      {canViewTrends && activityTrend ? (
        <section className="stagger-item space-y-3" style={staggerStyle(4)}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-heading text-lg font-semibold text-foreground">
                Tren 6 Bulan
              </h2>
              <p className="text-xs text-muted-foreground">
                Arus kas brankas dan aktivitas anggota per bulan (WIB).
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
              <Link href="/ringkasan-keuangan" className="gap-1 text-gold/90">
                Ringkasan Keuangan
                <ArrowUpRight className="size-3.5" />
              </Link>
            </Button>
          </div>
          <FinanceTrends treasury={treasuryTrend} activity={activityTrend} />
        </section>
      ) : null}

      {canReadInventory && catalogSummary ? (
        <section className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
          <Card
            style={staggerStyle(5)}
            className="surface-panel hover-lift stagger-item relative overflow-hidden border-gold/15"
          >
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-gold/6 to-transparent" />
            <CardHeader className="relative flex flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                  <Boxes className="size-4 text-gold" />
                </span>
                <div>
                  <CardTitle className="text-sm">Estimasi Nilai Stok</CardTitle>
                </div>
              </div>
              <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                <Link href="/brankas" className="gap-1 text-gold/90">
                  Brankas
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="relative space-y-4">
              <div>
                <p className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
                  Total nilai tercatat
                </p>
                <Money
                  value={catalogSummary.totalValue}
                  className="text-2xl font-semibold text-foreground"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    label: "Tersedia",
                    value: catalogSummary.tersedia,
                    tone: "text-status-approved",
                  },
                  {
                    label: "Menipis",
                    value: catalogSummary.menipis,
                    tone: "text-status-pending",
                  },
                  {
                    label: "Habis",
                    value: catalogSummary.habis,
                    tone: "text-status-rejected",
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-md border border-border/60 bg-background/25 px-2.5 py-2"
                  >
                    <p className="text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                      {stat.label}
                    </p>
                    <p className={`tnum mt-0.5 text-base font-semibold ${stat.tone}`}>
                      {formatNumber(stat.value)}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card
            style={staggerStyle(6)}
            className="surface-panel hover-lift stagger-item border-gold/15"
          >
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                  <PackageX className="size-4 text-gold" />
                </span>
                <div>
                  <CardTitle className="text-sm">Stok Perlu Perhatian</CardTitle>
                </div>
              </div>
              {lowStockItems.length > 0 ? (
                <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                  <Link
                    href="/brankas?status=menipis"
                    className="gap-1 text-gold/90"
                  >
                    Lihat semua
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {lowStockItems.length === 0 ? (
                <EmptyState
                  icon={Sparkles}
                  compact
                  title="Semua stok aman"
                />
              ) : (
                <ul className="divide-y divide-border/60">
                  {lowStockItems.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">
                          {item.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.category_name ?? "Tanpa kategori"} · tersedia{" "}
                          <span className="tnum">{formatNumber(item.available_stock)}</span>{" "}
                          {STOCK_UNIT_LABEL}
                        </p>
                      </div>
                      <StockBadge status={item.stock_status} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </section>
      ) : null}

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card
          style={staggerStyle(7)}
          className="surface-panel hover-lift stagger-item min-w-0 border-gold/15"
        >
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <ScrollText className="size-4 text-gold" />
              </span>
              <div>
                <CardTitle className="text-sm">Aktivitas Terbaru</CardTitle>
              </div>
            </div>
            {canReadAudit ? (
              <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                <Link href="/audit-log" className="gap-1 text-gold/90">
                  Lihat semua
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {!canReadAudit ? (
              <EmptyState
                icon={LockKeyhole}
                compact
                title="Audit log tidak dapat diakses"
              />
            ) : recentLogs.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                compact
                title="Belum ada aktivitas tercatat"
              />
            ) : (
              <ul className="divide-y divide-border/60">
                {recentLogs.map((log) => (
                  <li key={log.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-gold/70" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {getActivityActionLabel(log.action)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {log.entity}
                        {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}…` : ""}
                      </p>
                    </div>
                    <time className="shrink-0 text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div
          className="stagger-item min-w-0 space-y-4"
          style={staggerStyle(8)}
        >
          {canReadTreasury ? (
            <Card className="surface-panel hover-lift border-gold/15">
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                    <Receipt className="size-4 text-gold" />
                  </span>
                  <div>
                    <CardTitle className="text-sm">Transaksi Terbaru</CardTitle>
                  </div>
                </div>
                <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                  <Link href="/transactions" className="gap-1 text-gold/90">
                    Lihat semua
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {recentTransactions.items.length === 0 ? (
                  <EmptyState
                    icon={Receipt}
                    compact
                    title="Belum ada transaksi"
                  />
                ) : (
                  <ul className="divide-y divide-border/60">
                    {recentTransactions.items.map((trx) => {
                      const isIn = trx.type === "masuk" || trx.type === "setoran";

                      return (
                        <li
                          key={trx.id}
                          className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {trx.description}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {TREASURY_TYPE_LABELS[trx.type]} ·{" "}
                              {trx.account_name ?? "—"} ·{" "}
                              {formatDateTime(trx.created_at)}
                            </p>
                          </div>
                          <span
                            className={`tnum shrink-0 text-xs font-semibold ${
                              isIn ? "text-status-approved" : "text-status-rejected"
                            }`}
                          >
                            {isIn ? "+" : "-"}
                            <Money value={trx.amount} />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}

          <Card className="surface-panel hover-lift border-gold/15">
            <CardHeader>
              <CardTitle className="text-sm">Withdraw &amp; Deposit</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                {
                  icon: ShoppingBag,
                  label: "Withdraw menunggu",
                  value: pendingOrders === null ? "—" : String(pendingOrders),
                  href: canReviewOrders ? "/persetujuan?tab=withdraw" : "/order",
                },
                {
                  icon: HandCoins,
                  label: canReviewDeposits
                    ? "Setoran menunggu"
                    : "Pendapatan saya",
                  value: canReviewDeposits
                    ? pendingDeposits === null
                      ? "—"
                      : String(pendingDeposits)
                    : String(myEarnings.unpaid),
                  href: canReviewDeposits ? "/persetujuan?tab=setoran" : "/ringkasan",
                },
                {
                  icon: Wallet,
                  label: "Penarikan menunggu",
                  value: treasury ? String(treasury.pending) : "—",
                  href: canReadTreasury ? "/treasury" : null,
                },
              ].map((item) => {
                const content = (
                  <div className="flex items-center justify-between rounded-md border border-border/60 bg-background/25 px-3 py-2">
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      <item.icon className="size-4 text-gold/70" />
                      {item.label}
                    </span>
                    <span className="tnum text-sm font-semibold text-foreground">
                      {item.value}
                    </span>
                  </div>
                );

                return item.href ? (
                  <Link
                    key={item.label}
                    href={item.href}
                    className="block transition-colors hover:opacity-80"
                  >
                    {content}
                  </Link>
                ) : (
                  <div key={item.label}>{content}</div>
                );
              })}
            </CardContent>
          </Card>

          <Card className="surface-panel hover-lift border-gold/15">
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm">Pengumuman</CardTitle>
              </div>
              <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
                <Link href="/announcements" className="gap-1 text-gold/90">
                  Lihat semua
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {announcements.length === 0 ? (
                <EmptyState
                  icon={Sparkles}
                  compact
                  title="Belum ada pengumuman"
                />
              ) : (
                <ul className="divide-y divide-border/60">
                  {announcements.map((announcement) => (
                    <li
                      key={announcement.id}
                      className="py-2.5 first:pt-0 last:pb-0"
                    >
                      <Link
                        href="/announcements"
                        className="group block space-y-1"
                      >
                        <p className="flex items-start gap-1.5 text-xs font-medium text-foreground group-hover:text-gold">
                          {announcement.is_pinned ? (
                            <span className="mt-0.5 shrink-0 text-gold">
                              <Sparkles className="size-3.5" />
                            </span>
                          ) : null}
                          <span className="line-clamp-2">{announcement.title}</span>
                        </p>
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {announcement.body}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {announcement.author_name ?? "Pengelola"} ·{" "}
                          {formatDate(announcement.published_at)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  );
}