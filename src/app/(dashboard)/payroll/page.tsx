import type { Metadata } from "next";
import {
  Banknote,
  Receipt,
  ReceiptText,
  TrendingUp,
  Users,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import {
  getMyEarnings,
  listEarnings,
  listPayrolls,
} from "@/services/deposits";
import { PageHeader } from "@/components/layout/page-header";
import { PayPayrollDialog } from "@/components/deposits/pay-payroll-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportButton } from "@/components/ui/export-button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatDateTime, getInitials } from "@/lib/utils";
import { formatCurrency } from "@/lib/currency";
import { offsetTotals } from "@/lib/debt";
import { payrollDebtOffset, payrollNetAmount } from "@/lib/payroll";
import type { EarningsRow } from "@/types";

export const metadata: Metadata = { title: "Pendapatan" };

export default async function PayrollPage() {
  const current = await requireActiveMember();

  const canPay =
    current.isOyabun || current.permissions.includes("payroll.pay");

  const [myEarnings, earnings, payrolls] = await Promise.all([
    getMyEarnings(),
    canPay
      ? listEarnings()
      : Promise.resolve({ rows: [] as EarningsRow[], error: undefined }),
    listPayrolls({ userId: canPay ? undefined : current.user.id, limit: 30 }),
  ]);

  const totalUnpaid = earnings.rows.reduce(
    (sum, row) => sum + row.unpaid_amount,
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Pendapatan Anggota"
        title="Pendapatan"
        description="Nilai setoran terverifikasi yang menjadi hak anggota."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-xs text-gold"
            >
              <TrendingUp className="size-3.5" />
              Belum dibayar{" "}
              <Money
                value={canPay ? totalUnpaid : myEarnings.unpaid}
                className="text-xs font-semibold"
              />
            </Badge>
            <ExportButton dataset="payroll" />
          </div>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          {
            label: "Pendapatan saya",
            value: myEarnings.unpaid,
            tone: "text-gold",
          },
          {
            label: "Sudah dibayar",
            value: myEarnings.paid,
            tone: "text-status-approved",
          },
        ].map((stat) => (
          <Card key={stat.label} className="surface-panel stat-panel border-gold/12">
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
        <Card className="surface-panel stat-panel border-gold/12">
          <CardContent className="p-4">
            <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
              Setoran menunggu
            </p>
            <p className="tnum mt-1 text-2xl font-semibold text-foreground">
              {myEarnings.pending}
            </p>
          </CardContent>
        </Card>
      </section>

      {canPay ? (
        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <Users className="size-4 text-gold" />
              </span>
              <div>
                <CardTitle className="text-sm">Rekap Pendapatan Anggota</CardTitle>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {earnings.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {earnings.error}
              </div>
            ) : earnings.rows.length === 0 ? (
              <EmptyState
                icon={Users}
                compact
                title="Belum ada data pendapatan"
              />
            ) : (
              earnings.rows.map((row) => {
                const isSelf = row.user_id === current.user.id;
                const debtTotal = row.debt_putih + row.debt_kotor;
                const offsetPreview = offsetTotals(
                  { putih: row.unpaid_putih, kotor: row.unpaid_kotor },
                  { putih: row.debt_putih, kotor: row.debt_kotor }
                );

                return (
                  <div
                    key={row.user_id}
                    className="flex flex-col gap-2 rounded-md border border-border/60 bg-background/25 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar className="size-8 border border-gold/20">
                        <AvatarFallback className="bg-gold/8 text-xs font-semibold text-gold">
                          {getInitials(row.ic_name || row.username)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">
                          {row.ic_name}
                          {isSelf ? (
                            <span className="ml-1.5 text-[11px] tracking-wide text-gold uppercase">
                              kamu
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          @{row.username} · {row.unpaid_count} setoran belum
                          dibayar
                          {row.pending_count > 0
                            ? ` · ${row.pending_count} menunggu verifikasi`
                            : ""}
                        </p>
                        {debtTotal > 0 ? (
                          <p className="text-xs text-status-rejected">
                            Hutang withdraw{" "}
                            <Money
                              value={debtTotal}
                              className="text-xs font-medium text-status-rejected"
                            />
                            {offsetPreview.total > 0
                              ? ` · potong ${formatCurrency(offsetPreview.total)}`
                              : " · beda mata uang"}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right">
                        <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                          Belum dibayar
                        </p>
                        <Money
                          value={row.unpaid_amount}
                          className="text-sm font-semibold text-gold"
                        />
                      </div>
                      <PayPayrollDialog
                        member={{
                          user_id: row.user_id,
                          ic_name: row.ic_name,
                          unpaid_amount: row.unpaid_amount,
                          unpaid_putih: row.unpaid_putih,
                          unpaid_kotor: row.unpaid_kotor,
                          unpaid_count: row.unpaid_count,
                          debt_putih: row.debt_putih,
                          debt_kotor: row.debt_kotor,
                          debt_count: row.debt_count,
                        }}
                        trigger={
                          <Button
                            size="sm"
                            disabled={row.unpaid_amount <= 0 || isSelf}
                            title={
                              isSelf
                                ? "Tidak dapat membayar pendapatan sendiri"
                                : undefined
                            }
                            className="h-8 gap-1 bg-gold text-xs text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
                          >
                            <Banknote className="size-4" />
                            Bayar
                          </Button>
                        }
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card className="surface-panel border-gold/15">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <ReceiptText className="size-4 text-gold" />
            </span>
            <div>
              <CardTitle className="text-sm">Riwayat Pembayaran</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {payrolls.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {payrolls.error}
            </div>
          ) : payrolls.items.length === 0 ? (
            <EmptyState
              icon={Receipt}
              compact
              title="Belum ada pembayaran"
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {payrolls.items.map((payroll) => {
                const offset = payrollDebtOffset(payroll);
                const netPaid = payrollNetAmount(payroll);

                return (
                  <li
                    key={payroll.id}
                    className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {payroll.member_name ?? "Anggota"}
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          {payroll.deposit_count} setoran
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(payroll.created_at)}
                        {payroll.payer_name
                          ? ` · dibayar ${payroll.payer_name}`
                          : ""}
                      </p>
                      {payroll.note ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {payroll.note}
                        </p>
                      ) : null}
                      {offset > 0 ? (
                        <p className="mt-0.5 text-xs text-status-pending">
                          Bruto{" "}
                          <Money
                            value={payroll.total_amount}
                            className="text-xs text-muted-foreground"
                            mutedClassName="text-xs"
                          />{" "}
                          · potong hutang{" "}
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
                        value={netPaid}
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
