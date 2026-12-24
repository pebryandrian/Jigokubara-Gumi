import { Activity, Scale, Wallet } from "lucide-react";
import { BarPairChart } from "@/components/insights/bar-pair-chart";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Money } from "@/components/ui/money";
import type { ActivityTrend, CashflowTrend } from "@/services/insights";

interface FinanceTrendsProps {
  /** null bila akun tidak punya izin membaca brankas uang. */
  treasury: CashflowTrend | null;
  activity: ActivityTrend;
}

/**
 * Dua grafik tren 6 bulan di Ringkasan Keuangan:
 *   1. Arus kas brankas uang (masuk vs keluar, disetujui)
 *   2. Aktivitas anggota (setoran diverifikasi vs withdraw disetujui)
 */
export function FinanceTrends({ treasury, activity }: FinanceTrendsProps) {
  const net = treasury ? treasury.totalIn - treasury.totalOut : 0;

  return (
    <section
      className={`grid gap-4 ${treasury ? "lg:grid-cols-2" : "grid-cols-1"}`}
    >
      {treasury ? (
        <Card className="surface-panel hover-lift border-gold/15">
          <CardHeader className="flex flex-row items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
              <Wallet className="size-4 text-gold" />
            </span>
            <div className="min-w-0">
              <CardTitle className="text-sm">Arus Kas Brankas Uang</CardTitle>
              <p className="text-xs text-muted-foreground">
                6 bulan terakhir · transaksi disetujui
              </p>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {treasury.error ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {treasury.error}
              </p>
            ) : (
              <>
                <BarPairChart
                  points={treasury.points}
                  aLabel="Masuk"
                  bLabel="Keluar"
                  aClass="bg-emerald-400/75"
                  bClass="bg-rose-400/70"
                  aTextClass="text-emerald-300/90"
                  bTextClass="text-rose-300/90"
                  format="money"
                  totalA={treasury.totalIn}
                  totalB={treasury.totalOut}
                />
                <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/30 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Scale className="size-3.5 text-gold" />
                    Selisih 6 bulan
                  </span>
                  <Money
                    value={net}
                    className={`font-semibold ${
                      net >= 0 ? "text-status-approved" : "text-status-rejected"
                    }`}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card className="surface-panel hover-lift border-gold/15">
        <CardHeader className="flex flex-row items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
            <Activity className="size-4 text-gold" />
          </span>
          <div className="min-w-0">
            <CardTitle className="text-sm">Aktivitas Anggota</CardTitle>
            <p className="text-xs text-muted-foreground">
              Jumlah setoran diverifikasi vs withdraw disetujui per bulan
            </p>
          </div>
        </CardHeader>
        <CardContent>
          {activity.error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {activity.error}
            </p>
          ) : (
            <BarPairChart
              points={activity.points}
              aLabel="Setoran"
              bLabel="Withdraw"
              aClass="bg-gold/80"
              bClass="bg-sky-400/70"
              aTextClass="text-gold"
              bTextClass="text-sky-300"
              format="count"
              totalA={activity.totalDeposits}
              totalB={activity.totalWithdraws}
            />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
