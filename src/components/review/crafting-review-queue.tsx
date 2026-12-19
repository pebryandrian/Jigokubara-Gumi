import Link from "next/link";
import {
  BadgeCheck,
  ClipboardList,
  Clock3,
  Hammer,
  PackageCheck,
} from "lucide-react";
import {
  countCraftingByStatus,
  listCraftingForReview,
} from "@/services/crafting";
import { Pagination } from "@/components/layout/pagination";
import { CraftingReviewActions } from "@/components/crafting/crafting-review-actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { ProofPreview } from "@/components/ui/proof-preview";
import { formatDateTime, formatNumber, getInitials } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import {
  CRAFTING_STATUS_LABELS,
  type CraftingStatus,
} from "@/types";

const SUB_TABS: {
  value: CraftingStatus | "all";
  label: string;
  icon: typeof Clock3;
}[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "disetujui", label: "Disetujui", icon: BadgeCheck },
  { value: "ditolak", label: "Ditolak", icon: Hammer },
  { value: "all", label: "Semua", icon: ClipboardList },
];

export function isCraftingSubTab(value: string | undefined) {
  return SUB_TABS.some((item) => item.value === value);
}

function buildUrl(params: { sub: string; page?: number }) {
  const search = new URLSearchParams({ tab: "crafting", sub: params.sub });
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/persetujuan?${search.toString()}`;
}

interface CraftingReviewQueueProps {
  currentUserId: string;
  sub: CraftingStatus | "all";
  page: number;
}

export async function CraftingReviewQueue({
  currentUserId,
  sub,
  page,
}: CraftingReviewQueueProps) {
  const [result, pendingCount, approvedCount] = await Promise.all([
    listCraftingForReview({ status: sub, page, perPage: 15 }),
    countCraftingByStatus("menunggu"),
    countCraftingByStatus("disetujui"),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          variant="outline"
          className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-xs text-status-pending"
        >
          <Clock3 className="size-3.5" />
          {pendingCount} menunggu
        </Badge>
        <Badge
          variant="outline"
          className="gap-1.5 border-status-completed/30 bg-status-completed/10 px-2.5 py-1 text-xs text-status-completed"
        >
          <BadgeCheck className="size-3.5" />
          {approvedCount} disetujui
        </Badge>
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
            <item.icon className="size-4" />
            {item.label}
            {item.value === "menunggu" && pendingCount > 0 ? (
              <span className="tnum rounded-full border border-status-pending/30 bg-status-pending/10 px-1.5 py-0.5 text-xs text-status-pending">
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
              icon={Hammer}
              title={
                sub === "menunggu"
                  ? "Tidak ada permintaan crafting menunggu"
                  : "Tidak ada permintaan pada filter ini"
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((request) => {
            const isSelf = request.user_id === currentUserId;
            const requesterName =
              request.requester?.ic_name ?? "Anggota tidak dikenal";

            return (
              <Card key={request.id} className="surface-panel border-gold/12">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Avatar className="size-9 border border-gold/20">
                        <AvatarFallback className="bg-gold/10 text-xs font-semibold text-gold">
                          {getInitials(requesterName)}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium text-foreground">
                            {requesterName}
                          </p>
                          {isSelf ? (
                            <Badge
                              variant="outline"
                              className="border-gold/30 bg-gold/10 text-xs text-gold"
                            >
                              Milikmu
                            </Badge>
                          ) : null}
                          <StatusBadge
                            status={request.status}
                            label={CRAFTING_STATUS_LABELS[request.status]}
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          @{request.requester?.username ?? "—"}
                          {request.requester?.rank_name
                            ? ` · ${request.requester.rank_name}`
                            : ""}
                          {" · "}
                          {formatDateTime(request.created_at)}
                        </p>
                      </div>
                    </div>

                    <CraftingReviewActions
                      requestId={request.id}
                      status={request.status}
                      requesterName={requesterName}
                      isSelf={isSelf}
                      actualOutput={request.actual_output_quantity}
                      expectedOutput={request.output_quantity}
                    />
                  </div>

                  <div className="rounded-md border border-gold/25 bg-gold/[0.06] px-3 py-2">
                    <p className="text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                      Resep
                    </p>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-sm font-medium text-foreground">
                        {request.recipe_name}
                      </p>
                      <span
                        className={`flex shrink-0 items-center gap-1.5 text-sm ${
                          request.actual_output_quantity === 0
                            ? "text-status-rejected"
                            : "text-status-approved"
                        }`}
                      >
                        <PackageCheck className="size-4" />
                        {request.actual_output_quantity === 0
                          ? "Semua gagal"
                          : `${formatNumber(
                              request.actual_output_quantity ??
                                request.output_quantity
                            )} ${STOCK_UNIT_LABEL} ${request.output_item_name}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Maksimal bila semua berhasil:{" "}
                      {formatNumber(request.output_quantity)} {STOCK_UNIT_LABEL}
                      {request.actual_output_quantity !== null &&
                      request.actual_output_quantity !== undefined &&
                      request.actual_output_quantity > request.output_quantity ? (
                        <span className="text-status-pending">
                          {" "}
                          · di atas maksimal
                        </span>
                      ) : null}
                    </p>
                  </div>

                  <div className="space-y-1.5 rounded-md border border-border/60 bg-background/25 p-3">
                    <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                      Bahan yang di-withdraw
                    </p>
                    {(request.items ?? []).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <ItemThumb
                            imagePath={item.item_image}
                            size="sm"
                            className="size-7"
                          />
                          <span className="truncate text-foreground">
                            {item.item_name}
                          </span>
                        </span>
                        <span className="tnum shrink-0 text-muted-foreground">
                          {formatNumber(item.quantity)}{" "}
                          {STOCK_UNIT_LABEL}
                        </span>
                      </div>
                    ))}
                  </div>

                  {request.note ? (
                    <p className="rounded-md border border-border/60 bg-background/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Catatan pemohon:
                      </span>{" "}
                      {request.note}
                    </p>
                  ) : null}

                  {request.proof_url ? (
                    <div className="space-y-1.5">
                      <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                        Bukti crafting
                      </p>
                      <ProofPreview
                        url={request.proof_url}
                        alt={`Bukti crafting ${request.recipe_name}`}
                      />
                    </div>
                  ) : null}

                  {request.rejection_reason ? (
                    <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-xs leading-relaxed text-status-rejected">
                      Alasan penolakan: {request.rejection_reason}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}

          <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Total{" "}
              <span className="tnum font-medium text-foreground">
                {result.total}
              </span>{" "}
              permintaan
            </p>
            <Pagination
              page={result.page}
              totalPages={result.totalPages}
              makeHref={(target) => buildUrl({ sub, page: target })}
              label="permintaan"
            />
          </div>
        </div>
      )}
    </div>
  );
}
