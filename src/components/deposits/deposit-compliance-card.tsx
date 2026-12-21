import { CheckCircle2, Clock3, Users, XCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { formatDate, formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import {
  DEPOSIT_PERIOD_LABELS,
  type DepositProgress,
} from "@/types";
import type { DepositComplianceRule } from "@/services/deposits";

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

function memberStatus(
  member: DepositComplianceRule["members"][number],
  rule: DepositComplianceRule
): DepositProgress["status"] {
  if (member.met) return "terpenuhi";
  if (rule.ended) return "terlambat";
  if (member.pending > 0) return "kurang";
  if (member.verified > 0) return "kurang";
  return "belum";
}

/**
 * Rekap kepatuhan setoran wajib seluruh anggota aktif pada periode berjalan,
 * dikelompokkan per aturan aktif. Hanya tampil untuk peninjau setoran.
 */
export function DepositComplianceCard({
  rules,
}: {
  rules: DepositComplianceRule[];
}) {
  if (rules.length === 0) return null;

  return (
    <Card className="surface-panel border-gold/15">
      <CardHeader className="flex flex-row items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
          <Users className="size-4 text-gold" />
        </span>
        <div className="min-w-0">
          <CardTitle className="text-sm">Kepatuhan Anggota</CardTitle>
          <p className="text-xs text-muted-foreground">
            Periode berjalan — siapa yang sudah dan belum memenuhi target.
          </p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {rules.map((rule) => {
          const percent =
            rule.total_members > 0
              ? Math.round((rule.met_members / rule.total_members) * 100)
              : 0;

          return (
            <div
              key={rule.rule_id}
              className="space-y-3 rounded-lg border border-border/70 bg-background/25 p-3.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {rule.item_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Target {formatNumber(rule.target_quantity)}{" "}
                    {STOCK_UNIT_LABEL} · {DEPOSIT_PERIOD_LABELS[rule.period]} ·{" "}
                    {formatDate(rule.period_start)}–{formatDate(rule.period_end)}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-xs font-medium ${
                    rule.met_members >= rule.total_members &&
                    rule.total_members > 0
                      ? "text-status-approved"
                      : "text-status-pending"
                  }`}
                >
                  {rule.met_members} / {rule.total_members} memenuhi
                </span>
              </div>

              <Progress value={percent} className="h-1.5" />

              {rule.members.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Belum ada anggota aktif.
                </p>
              ) : (
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {rule.members.map((member) => {
                    const status = memberStatus(member, rule);
                    return (
                      <li
                        key={member.user_id}
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                          status === "terpenuhi"
                            ? "border-status-approved/25 bg-status-approved/[0.06]"
                            : status === "terlambat"
                              ? "border-status-rejected/25 bg-status-rejected/[0.06]"
                              : "border-border/60 bg-background/30"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {status === "terpenuhi" ? (
                            <CheckCircle2 className="size-3.5 shrink-0 text-status-approved" />
                          ) : status === "terlambat" ? (
                            <XCircle className="size-3.5 shrink-0 text-status-rejected" />
                          ) : (
                            <Clock3 className="size-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-foreground">
                              {member.name}
                            </span>
                            <span className="block truncate text-[11px] text-muted-foreground">
                              @{member.username}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="tnum block font-medium text-foreground">
                            {formatNumber(member.verified)} /{" "}
                            {formatNumber(rule.target_quantity)}
                          </span>
                          <span
                            className={`block text-[11px] font-medium ${STATUS_TONE[status]}`}
                          >
                            {STATUS_LABEL[status]}
                            {status === "kurang" && member.pending > 0
                              ? ` · ${formatNumber(member.pending)} menunggu`
                              : ""}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
