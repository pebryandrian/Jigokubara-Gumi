import type { Metadata } from "next";
import Link from "next/link";
import {
  CheckCircle2,
  Clock3,
  HandCoins,
  Receipt,
  Settings2,
  TrendingUp,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import {
  getDepositCompliance,
  getMyDepositProgress,
  getMyEarnings,
  listDepositRules,
  listMyDeposits,
} from "@/services/deposits";
import { listCatalog } from "@/services/inventory";
import { PageHeader } from "@/components/layout/page-header";
import { ExportButton } from "@/components/ui/export-button";
import { DepositComplianceCard } from "@/components/deposits/deposit-compliance-card";
import { DepositDialog } from "@/components/deposits/deposit-dialog";
import { DepositRuleDialog } from "@/components/deposits/deposit-rule-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { ProofPreview } from "@/components/ui/proof-preview";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatDateTime } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { staggerStyle } from "@/lib/stagger";
import {
  DEPOSIT_PERIOD_LABELS,
  type DepositProgress,
} from "@/types";

export const metadata: Metadata = { title: "Setoran Wajib" };

const PROGRESS_TONE: Record<DepositProgress["status"], string> = {
  terpenuhi: "text-status-approved",
  kurang: "text-status-pending",
  belum: "text-muted-foreground",
  terlambat: "text-status-rejected",
};

const PROGRESS_LABEL: Record<DepositProgress["status"], string> = {
  terpenuhi: "Terpenuhi",
  kurang: "Kurang",
  belum: "Belum mulai",
  terlambat: "Terlambat",
};

export default async function DepositsPage() {
  const current = await requireActiveMember();

  const canManageRules =
    current.isOyabun || current.permissions.includes("deposits.rules");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");

  const [progress, history, earnings, rules, catalog, compliance] =
    await Promise.all([
      getMyDepositProgress(),
      listMyDeposits({ limit: 30 }),
      getMyEarnings(),
      canManageRules
        ? listDepositRules({ includeInactive: true })
        : Promise.resolve({ items: [] }),
      canManageRules
        ? listCatalog({ includeInactive: false, sort: "nama", perPage: 200 })
        : Promise.resolve({ items: [], total: 0, page: 1, perPage: 200, totalPages: 1 }),
      canReviewDeposits
        ? getDepositCompliance()
        : Promise.resolve({ rules: [] }),
    ]);

  const ruleItemIds = new Set(rules.items.map((rule) => rule.item_id));
  const catalogItems = catalog.items
    .filter((item) => !item.is_sellable)
    .map((item) => ({
      id: item.id,
      name: item.name,
      unit: item.unit,
      deposit_price: item.deposit_price,
      pack_size: item.pack_size,
    }));
  const selectableItems = catalogItems.filter(
    (item) => !ruleItemIds.has(item.id)
  );

  const pendingCount = history.items.filter(
    (deposit) => deposit.status === "menunggu"
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Kewajiban Anggota"
        title="Setoran Wajib"
        description="Laporkan barang wajib yang sudah diserahkan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-xs text-status-pending"
              >
                <Clock3 className="size-3.5" />
                {pendingCount} menunggu
              </Badge>
            ) : null}
            <Badge
              variant="outline"
              className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-xs text-gold"
            >
              <TrendingUp className="size-3.5" />
              Belum dibayar <Money value={earnings.unpaid} className="text-xs font-semibold" />
            </Badge>
            <ExportButton dataset="setoran" label="Ekspor riwayat" />
          </div>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Belum dibayar", value: earnings.unpaid, tone: "text-gold" },
          { label: "Sudah dibayar", value: earnings.paid, tone: "text-status-approved" },
        ].map((stat, index) => (
          <Card
            key={stat.label}
            style={staggerStyle(index)}
            className="surface-panel stat-panel hover-lift stagger-item border-gold/12"
          >
            <CardContent className="p-4">
              <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
                {stat.label}
              </p>
              <Money
                value={stat.value}
                className={`mt-1 text-2xl font-semibold ${stat.tone}`}
              />
            </CardContent>
          </Card>
        ))}
        <Card
          style={staggerStyle(2)}
          className="surface-panel stat-panel hover-lift stagger-item border-gold/12"
        >
          <CardContent className="p-4">
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Setoran menunggu
            </p>
            <p className="tnum mt-1 text-2xl font-semibold text-foreground">
              {earnings.pending}
            </p>
          </CardContent>
        </Card>
      </section>

      <Card className="surface-panel border-gold/15">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <HandCoins className="size-4 text-gold" />
            </span>
            <div>
              <CardTitle className="text-sm">Progres Periode Berjalan</CardTitle>
            </div>
          </div>
          {canManageRules ? (
            <DepositRuleDialog
              items={selectableItems}
              trigger={
                <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
                  <Settings2 className="size-4" />
                  Atur
                </Button>
              }
            />
          ) : null}
        </CardHeader>
        <CardContent>
          {progress.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {progress.error}
            </div>
          ) : progress.progress.length === 0 ? (
            <EmptyState
              icon={HandCoins}
              compact
              title="Belum ada kewajiban setoran"
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {progress.progress.map((row) => {
                const total = row.verified_quantity + row.pending_quantity;
                const percent = Math.min(
                  100,
                  Math.round((total / row.target_quantity) * 100)
                );
                const remaining = Math.max(
                  0,
                  row.target_quantity - row.verified_quantity
                );

                return (
                  <div
                    key={row.rule_id}
                    className="space-y-3 rounded-lg border border-border/70 bg-background/25 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {row.item_name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {DEPOSIT_PERIOD_LABELS[row.period]} ·{" "}
                          {formatDate(row.period_start)} –{" "}
                          {formatDate(row.period_end)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-medium tracking-wide uppercase ${PROGRESS_TONE[row.status]}`}
                      >
                        {PROGRESS_LABEL[row.status]}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between">
                        <p className="tnum text-lg font-semibold text-foreground">
                          {row.verified_quantity}
                          <span className="text-xs font-normal text-muted-foreground">
                            {" "}
                            / {row.target_quantity}{" "}
                            {STOCK_UNIT_LABEL}
                          </span>
                        </p>
                        <span className="tnum text-xs text-muted-foreground">
                          {percent}%
                        </span>
                      </div>
                      <Progress value={percent} className="h-1.5" />
                      {row.pending_quantity > 0 ? (
                        <p className="text-xs text-status-pending">
                          {row.pending_quantity} {STOCK_UNIT_LABEL}{" "}
                          menunggu verifikasi
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                      <span className="text-xs text-muted-foreground">
                        Harga setor{" "}
                        <Money
                          value={row.deposit_price}
                          className="text-xs font-medium text-foreground"
                          mutedClassName="text-xs"
                        />
                      </span>
                      <DepositDialog
                        mode="setoran"
                        item={{
                          id: row.item_id,
                          name: row.item_name,
                          unit: row.unit,
                          deposit_price: row.deposit_price,
                          pack_size: row.pack_size,
                        }}
                        target={{
                          target_quantity: row.target_quantity,
                          remaining,
                        }}
                        trigger={
                          <Button
                            size="sm"
                            disabled={row.deposit_price === null}
                            className="h-8 gap-1 bg-gold text-xs text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
                          >
                            <HandCoins className="size-4" />
                            Lapor
                          </Button>
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <DepositComplianceCard rules={compliance.rules} />

      {canManageRules && rules.items.length > 0 ? (
        <Card className="surface-panel border-gold/12">
          <CardHeader>
            <CardTitle className="text-sm">Aturan Setoran Aktif</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {rules.items.map((rule) => (
              <div
                key={rule.id}
                className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-background/25 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">
                    {rule.item_name ?? "Barang"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Target {rule.target_quantity}{" "}
                    {STOCK_UNIT_LABEL} ·{" "}
                    {DEPOSIT_PERIOD_LABELS[rule.period]}
                    {rule.is_active ? "" : " · nonaktif"}
                  </p>
                </div>
                <DepositRuleDialog
                  items={catalogItems}
                  rule={rule}
                  trigger={
                    <Button variant="ghost" size="sm" className="h-8 text-xs">
                      Ubah
                    </Button>
                  }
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
              <CardTitle className="text-sm">Riwayat Setoran</CardTitle>
            </div>
          </div>
          <Button asChild variant="ghost" size="sm" className="h-8 text-xs">
            <Link href="/ringkasan" className="gap-1 text-gold/90">
              Ringkasan
              <CheckCircle2 className="size-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {history.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {history.error}
            </div>
          ) : history.items.length === 0 ? (
            <EmptyState
              icon={Receipt}
              compact
              title="Belum ada setoran"
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {history.items.map((deposit) => (
                <li key={deposit.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {deposit.quantity} {STOCK_UNIT_LABEL} {deposit.item_name ?? "Barang"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(deposit.created_at)} · periode{" "}
                        {formatDate(deposit.period_start)}–
                        {formatDate(deposit.period_end)}
                        {deposit.status === "diverifikasi"
                          ? deposit.payroll_id ||
                            deposit.payment_status === "lunas"
                            ? " · lunas"
                            : " · hutang"
                          : ""}
                      </p>
                      {deposit.rejection_reason ? (
                        <p className="mt-1 text-xs text-status-rejected">
                          {deposit.rejection_reason}
                        </p>
                      ) : null}
                      {deposit.proof_url ? (
                        <div className="mt-2">
                          <ProofPreview
                            url={deposit.proof_url}
                            alt="Bukti setoran"
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <Money
                        value={deposit.value}
                        className="text-sm font-semibold text-gold"
                      />
                      <div className="mt-0.5">
                        <StatusBadge
                          status={deposit.status}
                          label={
                            deposit.status === "diverifikasi"
                              ? "Diverifikasi"
                              : deposit.status === "menunggu"
                                ? "Menunggu"
                                : "Ditolak"
                          }
                        />
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
