import {
  ArrowDownLeft,
  ArrowUpRight,
  Handshake,
  History,
  MessageSquare,
  Wallet,
} from "lucide-react";
import { CancelBusinessButton } from "@/components/business/cancel-business-button";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/ui/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { dealValue } from "@/services/business";
import {
  BUSINESS_STATUS_LABELS,
  type BusinessDeal,
  type BusinessDealItem,
  type BusinessDirection,
} from "@/types";

interface BusinessHistoryProps {
  deals: BusinessDeal[];
}

function groupItems(items: BusinessDealItem[] | undefined, direction: BusinessDirection) {
  return (items ?? []).filter((item) => item.direction === direction);
}

function DirectionList({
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

export function BusinessHistory({ deals }: BusinessHistoryProps) {
  if (deals.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="Belum ada transaksi bisnis"
        description="Transaksi yang kamu ajukan akan tampil di sini."
      />
    );
  }

  return (
    <ul className="divide-y divide-border/60">
      {deals.map((deal) => {
        const out = groupItems(deal.items, "keluar");
        const masuk = groupItems(deal.items, "masuk");
        const outValue = dealValue(deal, "keluar");
        const inValue = dealValue(deal, "masuk");

        return (
          <li key={deal.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-gold/25 bg-gold/8 text-gold">
                  <Handshake className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {deal.partner_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    #{deal.id.slice(0, 8).toUpperCase()} ·{" "}
                    {formatDateTime(deal.created_at)}
                  </p>
                </div>
              </div>
              <StatusBadge
                status={deal.status}
                label={BUSINESS_STATUS_LABELS[deal.status]}
              />
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <DirectionList direction="keluar" items={out} />
              <DirectionList direction="masuk" items={masuk} />
            </div>

            {deal.money_amount ? (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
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
                  {deal.money_currency === "putih" ? "Uang Putih" : "Uang Merah"}
                </span>
              </p>
            ) : null}

            {outValue > 0 || inValue > 0 ? (
              <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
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
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <MessageSquare className="mt-0.5 size-3.5 shrink-0" />
                {deal.note}
              </p>
            ) : null}

            {deal.rejection_reason ? (
              <p className="mt-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
                Alasan ditolak: {deal.rejection_reason}
              </p>
            ) : null}

            {deal.status === "menunggu" ? (
              <div className="mt-2 flex justify-end">
                <CancelBusinessButton dealId={deal.id} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
