import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight, HandCoins } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn, formatDate, formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { DEPOSIT_PERIOD_LABELS, type DepositProgress } from "@/types";

const STATUS_LABEL: Record<DepositProgress["status"], string> = {
  terpenuhi: "Terpenuhi",
  kurang: "Kurang",
  belum: "Belum setor",
  terlambat: "Terlambat",
};

const STATUS_TONE: Record<DepositProgress["status"], string> = {
  terpenuhi: "text-status-approved",
  kurang: "text-status-pending",
  belum: "text-muted-foreground",
  terlambat: "text-status-rejected",
};

/**
 * Pengingat setoran wajib untuk anggota di dashboard: hanya tampil bila
 * masih ada kewajiban periode berjalan yang belum terpenuhi.
 */
export function DepositReminderCard({
  progress,
  className,
  style,
}: {
  progress: DepositProgress[];
  className?: string;
  style?: CSSProperties;
}) {
  const pending = progress.filter((row) => row.status !== "terpenuhi");
  if (pending.length === 0) return null;

  return (
    <Card
      className={cn("surface-panel border-status-pending/25", className)}
      style={style}
    >
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md border border-status-pending/30 bg-status-pending/10">
            <HandCoins className="size-4 text-status-pending" />
          </span>
          <div>
            <CardTitle className="text-sm">Setoran Wajib Belum Terpenuhi</CardTitle>
            <p className="text-xs text-muted-foreground">
              Periode berjalan — segera lengkapi setoranmu.
            </p>
          </div>
        </div>
        <Link
          href="/deposits"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-gold hover:text-gold/80"
        >
          Buka
          <ArrowUpRight className="size-3.5" />
        </Link>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        {pending.map((row) => {
          const total = row.verified_quantity + row.pending_quantity;
          const percent = Math.min(
            100,
            Math.round((total / row.target_quantity) * 100)
          );

          return (
            <Link
              key={row.rule_id}
              href="/deposits"
              className="hover-lift space-y-2 rounded-lg border border-border/70 bg-background/25 p-3 transition-colors hover:border-gold/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">
                    {row.item_name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {DEPOSIT_PERIOD_LABELS[row.period]} ·{" "}
                    {formatDate(row.period_start)}–{formatDate(row.period_end)}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-medium uppercase ${STATUS_TONE[row.status]}`}
                >
                  {STATUS_LABEL[row.status]}
                </span>
              </div>
              <Progress value={percent} className="h-1.5" />
              <div className="flex items-center justify-between text-xs">
                <span className="tnum text-foreground">
                  {formatNumber(row.verified_quantity)} /{" "}
                  {formatNumber(row.target_quantity)} {STOCK_UNIT_LABEL}
                </span>
                {row.pending_quantity > 0 ? (
                  <span className="tnum text-status-pending">
                    {formatNumber(row.pending_quantity)} menunggu
                  </span>
                ) : (
                  <span className="tnum text-muted-foreground">{percent}%</span>
                )}
              </div>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
