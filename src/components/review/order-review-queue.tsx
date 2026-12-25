import Link from "next/link";
import {
  BadgeCheck,
  ClipboardList,
  Clock3,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import {
  countOrdersByStatus,
  listOrdersForReview,
} from "@/services/orders";
import { Pagination } from "@/components/layout/pagination";
import { OrderReviewActions } from "@/components/orders/order-review-actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { ProofPreview } from "@/components/ui/proof-preview";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, getInitials } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { orderDebtBreakdown } from "@/lib/debt";
import {
  CURRENCY_LABELS,
  type OrderStatus,
} from "@/types";

const SUB_TABS: {
  value: OrderStatus | "all" | "hutang";
  label: string;
  icon: typeof Clock3;
}[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "disetujui", label: "Disetujui", icon: BadgeCheck },
  { value: "selesai", label: "Selesai", icon: ShoppingBag },
  { value: "hutang", label: "Hutang", icon: Wallet },
  { value: "all", label: "Semua", icon: ClipboardList },
];

export function isOrderSubTab(value: string | undefined) {
  return SUB_TABS.some((item) => item.value === value);
}

function buildUrl(params: { sub: string; page?: number }) {
  const search = new URLSearchParams({ tab: "withdraw", sub: params.sub });
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/persetujuan?${search.toString()}`;
}

interface OrderReviewQueueProps {
  currentUserId: string;
  sub: OrderStatus | "all" | "hutang";
  page: number;
}

export async function OrderReviewQueue({
  currentUserId,
  sub,
  page,
}: OrderReviewQueueProps) {
  const isDebt = sub === "hutang";

  const [result, pendingCount, approvedCount] = await Promise.all([
    listOrdersForReview(
      isDebt
        ? { status: "all", payment: "hutang", debtOnly: true, page, perPage: 15 }
        : { status: sub as OrderStatus | "all", page, perPage: 15 }
    ),
    countOrdersByStatus("menunggu"),
    countOrdersByStatus("disetujui"),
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
              icon={ClipboardList}
              title={
                sub === "menunggu"
                  ? "Tidak ada permintaan withdraw menunggu"
                  : sub === "hutang"
                    ? "Tidak ada hutang withdraw"
                    : "Tidak ada permintaan pada filter ini"
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((order) => {
            const isSelf = order.user_id === currentUserId;
            const requesterName =
              order.requester?.ic_name ?? "Anggota tidak dikenal";
            const debt = orderDebtBreakdown(order);
            const paidTotal =
              (order.paid_bersih ?? 0) + (order.paid_kotor ?? 0);
            const isPartial =
              order.payment_status === "hutang" && paidTotal > 0;
            const displayBersih = isPartial ? debt.bersih : order.total_bersih;
            const displayKotor = isPartial ? debt.kotor : order.total_kotor;

            return (
              <Card key={order.id} className="surface-panel border-gold/12">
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
                          <StatusBadge status={order.status} />
                          {order.payment_status === "hutang" ? (
                            <Badge
                              variant="outline"
                              className="border-status-pending/35 bg-status-pending/10 text-xs text-status-pending"
                            >
                              Hutang
                            </Badge>
                          ) : order.status === "disetujui" ||
                            order.status === "selesai" ? (
                            <Badge
                              variant="outline"
                              className="border-status-approved/30 bg-status-approved/10 text-xs text-status-approved"
                            >
                              Lunas
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          @{order.requester?.username ?? "—"}
                          {order.requester?.rank_name
                            ? ` · ${order.requester.rank_name}`
                            : ""}
                          {" · "}
                          {formatDateTime(order.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                          {isPartial ? "Sisa hutang" : "Total"}
                        </p>
                        {displayBersih > 0 ? (
                          <p className="text-sm font-semibold text-gold">
                            <Money
                              value={displayBersih}
                              className="text-sm font-semibold text-gold"
                              mutedClassName="text-xs"
                            />{" "}
                            <span className="text-xs font-normal">
                              Uang Putih
                            </span>
                          </p>
                        ) : null}
                        {displayKotor > 0 ? (
                          <p className="text-sm font-semibold text-rose-300">
                            <Money
                              value={displayKotor}
                              className="text-sm font-semibold text-rose-300"
                            />{" "}
                            <span className="text-xs font-normal">
                              Uang Merah
                            </span>
                          </p>
                        ) : null}
                        {displayBersih <= 0 && displayKotor <= 0 ? (
                          <Money
                            value={null}
                            mutedClassName="text-xs"
                          />
                        ) : null}
                        {isPartial ? (
                          <p className="text-xs text-muted-foreground">
                            Dipotong{" "}
                            <Money
                              value={paidTotal}
                              className="text-xs text-muted-foreground"
                              mutedClassName="text-xs"
                            />
                          </p>
                        ) : null}
                      </div>
                      <OrderReviewActions
                        orderId={order.id}
                        status={order.status}
                        paymentStatus={order.payment_status}
                        requesterName={requesterName}
                        isSelf={isSelf}
                      />
                    </div>
                  </div>

                  <div className="space-y-2 rounded-md border border-border/60 bg-background/25 p-3">
                    {(order.items ?? []).map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-col gap-1.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                      >
                        <span className="flex min-w-0 items-start gap-2 sm:items-center">
                          <ItemThumb
                            imagePath={item.item_image}
                            size="sm"
                            className="mt-0.5 size-8 shrink-0 sm:mt-0"
                          />
                          <span className="min-w-0">
                            <span className="block font-medium text-foreground">
                              {item.item_name}
                            </span>
                            {item.bundle_contents && item.bundle_contents.length > 0 ? (
                              <span className="block text-xs text-muted-foreground">
                                Isi:{" "}
                                {item.bundle_contents
                                  .map(
                                    (part) =>
                                      `${part.item_name} ${part.quantity}`
                                  )
                                  .join(", ")}
                              </span>
                            ) : null}
                          </span>
                          <span className="tnum shrink-0 text-xs text-muted-foreground">
                            ×{item.quantity}{" "}
                            {item.bundle_item_id ? "paket" : STOCK_UNIT_LABEL}
                          </span>
                        </span>
                        <span className="shrink-0 pl-10 text-right sm:pl-0">
                          <Money
                            value={item.subtotal}
                            className="text-sm font-medium text-foreground"
                            mutedClassName="text-xs"
                          />
                          {item.price_snapshot !== null ? (
                            <span className="ml-1.5 text-[11px] tracking-wide text-muted-foreground uppercase">
                              {CURRENCY_LABELS[item.currency_snapshot]}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.note ? (
                    <p className="rounded-md border border-border/60 bg-background/25 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                      <span className="font-medium text-foreground">
                        Catatan:
                      </span>{" "}
                      {order.note}
                    </p>
                  ) : null}

                  {order.proof_url ? (
                    <ProofPreview url={order.proof_url} alt="Bukti withdraw" />
                  ) : (
                    <p className="text-xs text-muted-foreground italic">
                      Tanpa bukti.
                    </p>
                  )}

                  {order.rejection_reason ? (
                    <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-xs leading-relaxed text-status-rejected">
                      Alasan penolakan: {order.rejection_reason}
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
