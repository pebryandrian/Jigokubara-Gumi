import type { Metadata } from "next";
import Link from "next/link";
import {
  BadgeCheck,
  Clock3,
  HandCoins,
  ShieldAlert,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import {
  countDepositsByStatus,
  listDepositsForReview,
} from "@/services/deposits";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { DepositReviewActions } from "@/components/deposits/deposit-review-actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatDateTime, getInitials } from "@/lib/utils";
import { ITEM_UNIT_LABELS, type DepositStatus } from "@/types";

export const metadata: Metadata = { title: "Verifikasi Setoran" };

const TABS: { value: DepositStatus | "all"; label: string; icon: typeof Clock3 }[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "diverifikasi", label: "Diverifikasi", icon: BadgeCheck },
  { value: "all", label: "Semua", icon: HandCoins },
];

interface ReviewPageProps {
  searchParams: Promise<{ tab?: string; page?: string }>;
}

function buildUrl(params: { tab: string; page?: number }) {
  const search = new URLSearchParams();
  search.set("tab", params.tab);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/deposits/review?${search.toString()}`;
}

export default async function DepositReviewPage({
  searchParams,
}: ReviewPageProps) {
  const current = await requirePermission("deposits.review");
  const params = await searchParams;

  const tab = TABS.some((item) => item.value === params.tab)
    ? (params.tab as DepositStatus | "all")
    : "menunggu";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [result, pendingCount, verifiedCount] = await Promise.all([
    listDepositsForReview({ status: tab, page, perPage: 15 }),
    countDepositsByStatus("menunggu"),
    countDepositsByStatus("diverifikasi"),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Verifikasi Setoran"
        title="Verifikasi Setoran"
        description="Pastikan barang benar-benar diterima di brankas game sebelum memverifikasi. Setoran yang diverifikasi menambah stok dan pendapatan anggota."
        actions={
          <div className="flex items-center gap-2">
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
        }
      />

      <div className="flex items-start gap-3 rounded-lg border border-gold/20 bg-gold/5 px-4 py-3">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-gold" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Setoran milikmu sendiri ditandai dan tombol verifikasi dinonaktifkan.
          Aturan ini juga ditegakkan di RPC database.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {TABS.map((item) => (
          <Link
            key={item.value}
            href={buildUrl({ tab: item.value })}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === item.value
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
                tab === "menunggu"
                  ? "Tidak ada setoran menunggu"
                  : "Tidak ada setoran pada filter ini"
              }
              description="Setoran baru dari anggota akan muncul di sini untuk diverifikasi."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((deposit) => {
            const isSelf = deposit.user_id === current.user.id;
            const memberName = deposit.requester?.ic_name ?? "Anggota";

            return (
              <Card key={deposit.id} className="surface-panel border-gold/12">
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
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
                          @{deposit.requester?.username ?? "—"}
                          {" · "}
                          {formatDateTime(deposit.created_at)} · periode{" "}
                          {formatDate(deposit.period_start)}–
                          {formatDate(deposit.period_end)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                          Nilai
                        </p>
                        <Money
                          value={deposit.value}
                          className="text-sm font-semibold text-gold"
                        />
                      </div>
                      {deposit.status === "menunggu" ? (
                        <DepositReviewActions
                          depositId={deposit.id}
                          memberName={memberName}
                          itemName={deposit.item_name ?? "Barang"}
                          quantity={deposit.quantity}
                          isSelf={isSelf}
                        />
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          {deposit.payroll_id ? "Sudah dibayar" : "—"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border/60 bg-background/25 px-3 py-2 text-xs">
                    <span className="flex items-center gap-2">
                      <ItemThumb
                        imagePath={deposit.item_image}
                        size="sm"
                        className="size-7"
                      />
                      <span className="text-foreground">
                        {deposit.quantity}× {deposit.item_name ?? "Barang"}
                      </span>
                      <span className="text-muted-foreground">
                        {deposit.unit ? ITEM_UNIT_LABELS[deposit.unit] : ""}
                      </span>
                    </span>
                    <span className="text-muted-foreground">
                      Harga setor{" "}
                      <Money
                        value={deposit.unit_price}
                        className="text-[11px] text-foreground"
                      />
                    </span>
                  </div>

                  {deposit.note ? (
                    <p className="text-[11px] text-muted-foreground">
                      Catatan anggota: {deposit.note}
                    </p>
                  ) : null}

                  {deposit.rejection_reason ? (
                    <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-[11px] leading-relaxed text-status-rejected">
                      Alasan penolakan: {deposit.rejection_reason}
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
              makeHref={(target) => buildUrl({ tab, page: target })}
              label="setoran"
            />
          </div>
        </div>
      )}
    </div>
  );
}
