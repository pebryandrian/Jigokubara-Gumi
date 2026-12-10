import Link from "next/link";
import Image from "next/image";
import { BadgeCheck, Clock3, HandCoins, ShieldAlert } from "lucide-react";
import {
  countDepositsByStatus,
  listDepositsForReview,
} from "@/services/deposits";
import { Pagination } from "@/components/layout/pagination";
import { DepositReviewActions } from "@/components/deposits/deposit-review-actions";
import { DepositSettleAction } from "@/components/deposits/deposit-settle-action";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatDateTime, getInitials } from "@/lib/utils";
import { ITEM_UNIT_LABELS, type Deposit, type DepositStatus } from "@/types";

const SUB_TABS: {
  value: DepositStatus | "all";
  label: string;
  icon: typeof Clock3;
}[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "diverifikasi", label: "Diverifikasi", icon: BadgeCheck },
  { value: "all", label: "Semua", icon: HandCoins },
];

export function isDepositSubTab(value: string | undefined) {
  return SUB_TABS.some((item) => item.value === value);
}

function buildUrl(params: { sub: string; page?: number }) {
  const search = new URLSearchParams({ tab: "setoran", sub: params.sub });
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/persetujuan?${search.toString()}`;
}

/**
 * Satu kiriman deposit (batch) disimpan sebagai beberapa baris setoran.
 * Baris dengan batch dan status yang sama digabung agar Waka melihat satu
 * kartu per kiriman — catatan dan bukti screenshot tidak tampil berulang.
 */
function groupDeposits(rows: Deposit[]): Deposit[][] {
  const groups = new Map<string, Deposit[]>();

  for (const row of rows) {
    const key = `${row.batch_id ?? row.id}:${row.status}`;
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }

  return [...groups.values()];
}

interface DepositReviewQueueProps {
  currentUserId: string;
  sub: DepositStatus | "all";
  page: number;
}

export async function DepositReviewQueue({
  currentUserId,
  sub,
  page,
}: DepositReviewQueueProps) {
  const [result, pendingCount, verifiedCount] = await Promise.all([
    listDepositsForReview({ status: sub, page, perPage: 15 }),
    countDepositsByStatus("menunggu"),
    countDepositsByStatus("diverifikasi"),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="outline"
          className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-[10px] text-status-pending"
        >
          <Clock3 className="size-3" />
          {pendingCount} menunggu
        </Badge>
        <Badge
          variant="outline"
          className="gap-1.5 border-status-approved/30 bg-status-approved/10 px-2.5 py-1 text-[10px] text-status-approved"
        >
          <BadgeCheck className="size-3" />
          {verifiedCount} terverifikasi
        </Badge>
      </div>

      <div className="flex items-start gap-3 rounded-lg border border-gold/20 bg-gold/5 px-4 py-3">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-gold" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Pastikan barang benar-benar diterima di brankas game. Setoran milikmu
          sendiri ditandai dan tombol verifikasi dinonaktifkan.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {SUB_TABS.map((item) => (
          <Link
            key={item.value}
            href={buildUrl({ sub: item.value })}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              sub === item.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="size-3.5" />
            {item.label}
            {item.value === "menunggu" && pendingCount > 0 ? (
              <span className="tnum rounded-full border border-status-pending/30 bg-status-pending/10 px-1.5 py-0.5 text-[10px] text-status-pending">
                {pendingCount}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      {result.error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
          {result.error}
        </div>
      ) : result.items.length === 0 ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            <EmptyState
              icon={HandCoins}
              title={
                sub === "menunggu"
                  ? "Tidak ada setoran menunggu"
                  : "Tidak ada setoran pada filter ini"
              }
              description="Setoran baru dari anggota akan muncul di sini untuk diverifikasi."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {groupDeposits(result.items).map((group) => {
            const first = group[0];
            const isSelf = first.user_id === currentUserId;
            const memberName = first.requester?.ic_name ?? "Anggota";
            const isBatch = group.length > 1;
            const totalValue = group.reduce((sum, row) => sum + row.value, 0);
            const pendingIds = group
              .filter((row) => row.status === "menunggu")
              .map((row) => row.id);
            const summary = group
              .map((row) => `${row.quantity}× ${row.item_name ?? "Barang"}`)
              .join(", ");
            const note = group.find((row) => row.note)?.note ?? null;
            const proofUrl =
              group.find((row) => row.proof_url)?.proof_url ?? null;
            const rejectionReason =
              group.find((row) => row.rejection_reason)?.rejection_reason ?? null;
            const batchId = first.batch_id;
            const isPaid =
              Boolean(first.payroll_id) || first.payment_status === "lunas";

            return (
              <Card key={group.map((row) => row.id).join("-")} className="surface-panel border-gold/12">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Avatar className="size-9 border border-gold/20">
                        <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                          {getInitials(memberName)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-foreground">
                            {memberName}
                          </p>
                          {isSelf ? (
                            <Badge
                              variant="outline"
                              className="border-gold/30 bg-gold/8 text-[9px] text-gold"
                            >
                              Setoran kamu
                            </Badge>
                          ) : null}
                          <StatusBadge
                            status={first.status}
                            label={
                              first.status === "diverifikasi"
                                ? "Diverifikasi"
                                : first.status === "menunggu"
                                  ? "Menunggu"
                                  : "Ditolak"
                            }
                          />
                          {first.status === "diverifikasi" ? (
                            <Badge
                              variant="outline"
                              className={
                                isPaid
                                  ? "border-status-approved/30 bg-status-approved/10 text-[9px] text-status-approved"
                                  : "border-status-pending/30 bg-status-pending/10 text-[9px] text-status-pending"
                              }
                            >
                              {isPaid ? "Lunas" : "Hutang"}
                            </Badge>
                          ) : null}
                          {isBatch ? (
                            <Badge
                              variant="outline"
                              className="border-border/70 text-[9px] text-muted-foreground"
                            >
                              {group.length} barang
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          @{first.requester?.username ?? "—"}
                          {" · "}
                          {formatDateTime(first.created_at)} · periode{" "}
                          {formatDate(first.period_start)}–
                          {formatDate(first.period_end)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                          Nilai
                        </p>
                        <Money
                          value={totalValue}
                          className="text-sm font-semibold text-gold"
                        />
                      </div>
                      {pendingIds.length > 0 ? (
                        <DepositReviewActions
                          depositIds={pendingIds}
                          memberName={memberName}
                          summary={summary}
                          isSelf={isSelf}
                        />
                      ) : first.status === "diverifikasi" ? (
                        isPaid ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-status-approved">
                            <BadgeCheck className="size-3.5" />
                            Sudah dibayar
                          </span>
                        ) : (
                          <DepositSettleAction
                            depositIds={group.map((row) => row.id)}
                            memberName={memberName}
                            totalValue={totalValue}
                            isSelf={isSelf}
                          />
                        )
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-1.5 rounded-md border border-border/60 bg-background/25 p-3">
                    {group.map((row) => (
                      <div
                        key={row.id}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ItemThumb
                            imagePath={row.item_image}
                            size="sm"
                            className="size-7"
                          />
                          <span className="truncate text-foreground">
                            {row.quantity}× {row.item_name ?? "Barang"}
                          </span>
                          <span className="shrink-0 text-muted-foreground">
                            {row.unit ? ITEM_UNIT_LABELS[row.unit] : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-right text-muted-foreground">
                          {row.quantity > 1 ? (
                            <>
                              <Money
                                value={row.unit_price}
                                className="text-[10px] text-muted-foreground"
                              />{" "}
                              ×{row.quantity}{" "}
                            </>
                          ) : null}
                          <Money
                            value={row.value}
                            className="text-[11px] text-gold"
                          />
                        </span>
                      </div>
                    ))}
                  </div>

                  {note ? (
                    <p className="rounded-md border border-border/60 bg-background/25 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Catatan:
                      </span>{" "}
                      {note}
                    </p>
                  ) : null}

                  {batchId ? (
                    <p className="text-[10px] text-muted-foreground">
                      Batch #{batchId.slice(0, 8).toUpperCase()}
                      {isBatch
                        ? ` — satu kiriman berisi ${group.length} barang.`
                        : " — satu kiriman."}
                    </p>
                  ) : null}

                  {proofUrl ? (
                    <a
                      href={proofUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block w-fit overflow-hidden rounded-lg border border-border/70 transition-colors hover:border-gold/40"
                    >
                      <Image
                        src={proofUrl}
                        alt="Bukti deposit"
                        width={640}
                        height={360}
                        unoptimized
                        className="max-h-40 w-auto object-contain"
                      />
                      <span className="block border-t border-border/60 px-3 py-1.5 text-[10px] text-gold">
                        Buka bukti di tab baru
                      </span>
                    </a>
                  ) : (
                    <p className="text-[10px] text-muted-foreground italic">
                      Tanpa bukti screenshot.
                    </p>
                  )}

                  {rejectionReason ? (
                    <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-[11px] leading-relaxed text-status-rejected">
                      Alasan penolakan: {rejectionReason}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}

          <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-muted-foreground">
              Total{" "}
              <span className="tnum font-medium text-foreground">
                {result.total}
              </span>{" "}
              setoran
            </p>
            <Pagination
              page={result.page}
              totalPages={result.totalPages}
              makeHref={(target) => buildUrl({ sub, page: target })}
              label="setoran"
            />
          </div>
        </div>
      )}
    </div>
  );
}
