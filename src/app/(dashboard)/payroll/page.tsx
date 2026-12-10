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
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatDateTime, getInitials } from "@/lib/utils";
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
  const membersWithUnpaid = earnings.rows.filter(
    (row) => row.unpaid_amount > 0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Pendapatan Anggota"
        title="Pendapatan"
        description="Akumulasi nilai setoran terverifikasi yang belum dibayar. Nilai memakai harga setor sebagai snapshot."
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] text-gold"
          >
            <TrendingUp className="size-3" />
            Belum dibayar{" "}
            <Money
              value={canPay ? totalUnpaid : myEarnings.unpaid}
              className="text-[10px] font-semibold"
            />
          </Badge>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          {
            label: "Pendapatan saya",
            value: myEarnings.unpaid,
            tone: "text-gold",
            note: "belum dibayar",
          },
          {
            label: "Sudah dibayar",
            value: myEarnings.paid,
            tone: "text-status-approved",
            note: "total diterima",
          },
        ].map((stat) => (
          <Card key={stat.label} className="surface-panel border-gold/12">
            <CardContent className="p-4">
              <p className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
                {stat.label}
              </p>
              <Money
                value={stat.value}
                className={`mt-1 text-2xl font-semibold ${stat.tone}`}
              />
              <p className="text-[10px] text-muted-foreground">{stat.note}</p>
            </CardContent>
          </Card>
        ))}
        <Card className="surface-panel border-gold/12">
          <CardContent className="p-4">
            <p className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
              Setoran menunggu
            </p>
            <p className="tnum mt-1 text-2xl font-semibold text-foreground">
              {myEarnings.pending}
            </p>
            <p className="text-[10px] text-muted-foreground">
              belum masuk pendapatan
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
                <p className="text-[10px] text-muted-foreground">
                  {membersWithUnpaid.length} anggota memiliki saldo belum dibayar
                </p>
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
                description="Rekap muncul setelah ada anggota aktif dengan setoran terverifikasi."
              />
            ) : (
              earnings.rows.map((row) => {
                const isSelf = row.user_id === current.user.id;

                return (
                  <div
                    key={row.user_id}
                    className="flex flex-col gap-2 rounded-md border border-border/60 bg-background/25 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar className="size-8 border border-gold/20">
                        <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                          {getInitials(row.ic_name || row.username)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">
                          {row.ic_name}
                          {isSelf ? (
                            <span className="ml-1.5 text-[9px] tracking-wide text-gold uppercase">
                              kamu
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          @{row.username} · {row.unpaid_count} setoran belum
                          dibayar
                          {row.pending_count > 0
                            ? ` · ${row.pending_count} menunggu verifikasi`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right">
                        <p className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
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
                          unpaid_count: row.unpaid_count,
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
                            className="h-7 gap-1 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
                          >
                            <Banknote className="size-3.5" />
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
              <p className="text-[10px] text-muted-foreground">
                {canPay ? "Seluruh anggota" : "Pembayaran untukmu"}
              </p>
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
              description="Pembayaran pendapatan yang tercatat akan muncul di sini."
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {payrolls.items.map((payroll) => (
                <li
                  key={payroll.id}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">
                      {payroll.member_name ?? "Anggota"}
                      <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                        {payroll.deposit_count} setoran
                      </span>
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {formatDateTime(payroll.created_at)}
                      {payroll.payer_name ? ` · dibayar ${payroll.payer_name}` : ""}
                    </p>
                    {payroll.note ? (
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {payroll.note}
                      </p>
                    ) : null}
                  </div>
                  <Money
                    value={payroll.total_amount}
                    className="shrink-0 text-sm font-semibold text-status-approved"
                  />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
