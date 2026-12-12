import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  ClipboardList,
  Clock3,
  Handshake,
  Wallet,
} from "lucide-react";
import {
  countBusinessByStatus,
  dealValue,
  listBusinessDealsForReview,
} from "@/services/business";
import { Pagination } from "@/components/layout/pagination";
import { BusinessReviewActions } from "@/components/business/business-review-actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/ui/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, formatNumber, getInitials } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import {
  BUSINESS_STATUS_LABELS,
  type BusinessDeal,
  type BusinessDealItem,
  type BusinessDirection,
  type BusinessStatus,
} from "@/types";

const SUB_TABS: {
  value: BusinessStatus | "all";
  label: string;
  icon: typeof Clock3;
}[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "disetujui", label: "Disetujui", icon: BadgeCheck },
  { value: "ditolak", label: "Ditolak", icon: Handshake },
  { value: "all", label: "Semua", icon: ClipboardList },
];

export function isBusinessSubTab(value: string | undefined) {
  return SUB_TABS.some((item) => item.value === value);
}

function buildUrl(params: { sub: string; page?: number }) {
  const search = new URLSearchParams({ tab: "bisnis", sub: params.sub });
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/persetujuan?${search.toString()}`;
}

interface BusinessReviewQueueProps {
  currentUserId: string;
  sub: BusinessStatus | "all";
  page: number;
}

function LineGroup({
  direction,
  items,
}: {
  direction: BusinessDirection;
  items: BusinessDealItem[];
}) {
  const isOut = direction === "keluar";

  return (
    <div className="space-y-1">
      <p
        className={`flex items-center gap-1.5 text-[11px] tracking-[0.12em] uppercase ${
          isOut ? "text-rose-300" : "text-status-approved"
        }`}
      >
        {isOut ? (
          <ArrowUpRight className="size-3.5" />
        ) : (
          <ArrowDownLeft className="size-3.5" />
        )}
        {isOut ? "Keluar" : "Masuk"}
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">—</p>
      ) : (
        <ul className="space-y-1">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <ItemThumb
                  imagePath={item.item_image}
                  size="sm"
                  className="size-5"
                />
                <span className="truncate text-foreground">
                  {item.item_name}
                </span>
              </span>
              <span className="tnum shrink-0 text-muted-foreground">
                {formatNumber(item.quantity)} {STOCK_UNIT_LABEL}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export async function BusinessReviewQueue({
  currentUserId,
  sub,
  page,
}: BusinessReviewQueueProps) {
  const [result, pendingCount, approvedCount] = await Promise.all([
    listBusinessDealsForReview({ status: sub, page, perPage: 15 }),
    countBusinessByStatus("menunggu"),
    countBusinessByStatus("disetujui"),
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
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          {result.error}
        </div>
      ) : result.items.length === 0 ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            <EmptyState
              icon={Handshake}
              title={
                sub === "menunggu"
                  ? "Tidak ada transaksi bisnis menunggu"
                  : "Tidak ada transaksi pada filter ini"
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((deal: BusinessDeal) => {
            const isSelf = deal.user_id === currentUserId;
            const requesterName =
              deal.requester?.ic_name ?? "Anggota tidak dikenal";
            const outItems = (deal.items ?? []).filter(
              (item) => item.direction === "keluar"
            );
            const inItems = (deal.items ?? []).filter(
              (item) => item.direction === "masuk"
            );
            const outValue = dealValue(deal, "keluar");
            const inValue = dealValue(deal, "masuk");

            return (
              <Card key={deal.id} className="surface-panel border-gold/12">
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
                              className="border-gold/30 bg-gold/10 text-[11px] text-gold"
                            >
                              Milikmu
                            </Badge>
                          ) : null}
                          <StatusBadge
                            status={deal.status}
                            label={BUSINESS_STATUS_LABELS[deal.status]}
                          />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          @{deal.requester?.username ?? "—"}
                          {deal.requester?.rank_name
                            ? ` · ${deal.requester.rank_name}`
                            : ""}
                          {" · "}
                          {formatDateTime(deal.created_at)}
                        </p>
                      </div>
                    </div>

                    <BusinessReviewActions
                      dealId={deal.id}
                      status={deal.status}
                      requesterName={requesterName}
                      partnerName={deal.partner_name}
                      isSelf={isSelf}
                      outCount={outItems.length}
                      inCount={inItems.length}
                    />
                  </div>

                  <div className="rounded-md border border-gold/25 bg-gold/[0.06] px-3 py-2">
                    <p className="text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                      Mitra
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">
                      {deal.partner_name}
                    </p>
                  </div>

                  <div className="grid gap-3 rounded-md border border-border/60 bg-background/25 p-3 sm:grid-cols-2">
                    <LineGroup direction="keluar" items={outItems} />
                    <LineGroup direction="masuk" items={inItems} />
                  </div>

                  {deal.money_amount ? (
                    <p className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Wallet className="size-3.5 text-gold" />
                      <span className="text-muted-foreground">
                        {deal.money_direction === "keluar"
                          ? "Kita bayar"
                          : "Kita terima"}
                      </span>
                      <Money
                        value={deal.money_amount}
                        className={`font-semibold ${
                          deal.money_direction === "keluar"
                            ? "text-rose-300"
                            : "text-status-approved"
                        }`}
                        mutedClassName="text-muted-foreground"
                      />
                      <span className="text-muted-foreground">
                        {deal.money_currency === "putih"
                          ? "Uang Putih"
                          : "Uang Merah"}
                      </span>
                    </p>
                  ) : null}

                  {outValue > 0 || inValue > 0 ? (
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Nilai keluar{" "}
                        <Money
                          value={outValue}
                          className="text-rose-300"
                          mutedClassName="text-muted-foreground"
                        />
                      </span>
                      <span>
                        Nilai masuk{" "}
                        <Money
                          value={inValue}
                          className="text-status-approved"
                          mutedClassName="text-muted-foreground"
                        />
                      </span>
                    </p>
                  ) : null}

                  {deal.note ? (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Catatan: {deal.note}
                    </p>
                  ) : null}

                  {deal.rejection_reason ? (
                    <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                      Alasan ditolak: {deal.rejection_reason}
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}

          <Pagination
            page={result.page}
            totalPages={result.totalPages}
            makeHref={(target) => buildUrl({ sub, page: target })}
            label="transaksi"
          />
        </div>
      )}
    </div>
  );
}
