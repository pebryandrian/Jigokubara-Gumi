import type { Metadata } from "next";
import Link from "next/link";
import {
  BadgeCheck,
  ClipboardList,
  Clock3,
  ShieldAlert,
  ShoppingBag,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import {
  countOrdersByStatus,
  listOrdersForReview,
} from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { OrderReviewActions } from "@/components/orders/order-review-actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, getInitials } from "@/lib/utils";
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  type OrderStatus,
} from "@/types";

export const metadata: Metadata = { title: "Permintaan Ambil" };

const TABS: { value: OrderStatus | "all"; label: string; icon: typeof Clock3 }[] = [
  { value: "menunggu", label: "Menunggu", icon: Clock3 },
  { value: "disetujui", label: "Disetujui", icon: BadgeCheck },
  { value: "selesai", label: "Selesai", icon: ShoppingBag },
  { value: "all", label: "Semua", icon: ClipboardList },
];

interface PermintaanPageProps {
  searchParams: Promise<{ tab?: string; page?: string }>;
}

function buildUrl(params: { tab: string; page?: number }) {
  const search = new URLSearchParams();
  search.set("tab", params.tab);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/permintaan?${search.toString()}`;
}

export default async function PermintaanPage({
  searchParams,
}: PermintaanPageProps) {
  const current = await requirePermission("orders.review");
  const params = await searchParams;

  const tab = TABS.some((item) => item.value === params.tab)
    ? (params.tab as OrderStatus | "all")
    : "menunggu";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [result, pendingCount, approvedCount] = await Promise.all([
    listOrdersForReview({ status: tab, page, perPage: 15 }),
    countOrdersByStatus("menunggu"),
    countOrdersByStatus("disetujui"),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Peninjauan Ambil"
        title="Permintaan Ambil"
        description="ACC permintaan ambil untuk mengurangi stok, atau tolak dengan alasan. Kamu tidak dapat memproses permintaan milikmu sendiri."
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
              className="gap-1.5 border-status-completed/30 bg-status-completed/10 px-2.5 py-1 text-[10px] text-status-completed"
            >
              <BadgeCheck className="size-3" />
              {approvedCount} disetujui
            </Badge>
          </div>
        }
      />

      <div className="flex items-start gap-3 rounded-lg border border-gold/20 bg-gold/5 px-4 py-3">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-gold" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Permintaan milikmu sendiri ditandai dan tombol ACC/Tolak dinonaktifkan.
          Aturan ini juga ditegakkan di RPC database, jadi tidak bisa dilewati.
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
              icon={ClipboardList}
              title={
                tab === "menunggu"
                  ? "Tidak ada permintaan ambil menunggu"
                  : "Tidak ada permintaan pada filter ini"
              }
              description="Permintaan ambil baru dari anggota akan muncul di sini untuk ditinjau."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((order) => {
            const isSelf = order.user_id === current.user.id;
            const requesterName =
              order.requester?.ic_name ?? "Anggota tidak dikenal";

            return (
              <Card key={order.id} className="surface-panel border-gold/12">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Avatar className="size-9 border border-gold/20">
                        <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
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
                              className="border-gold/30 bg-gold/8 text-[9px] text-gold"
                            >
                              Milikmu
                            </Badge>
                          ) : null}
                          <StatusBadge status={order.status} />
                        </div>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">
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
                        <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                          Total
                        </p>
                        <Money
                          value={order.total_bersih || null}
                          className="text-sm font-semibold text-gold"
                          mutedClassName="text-[10px]"
                        />
                        {order.total_kotor > 0 ? (
                          <p className="text-[10px] text-rose-300">
                            <Money
                              value={order.total_kotor}
                              className="text-[10px] font-medium"
                            />{" "}
                            Uang Merah
                          </p>
                        ) : null}
                      </div>
                      <OrderReviewActions
                        orderId={order.id}
                        status={order.status}
                        requesterName={requesterName}
                        isSelf={isSelf}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 rounded-md border border-border/60 bg-background/25 p-3">
                    {(order.items ?? []).map((item) => (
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
                          <span className="tnum shrink-0 text-muted-foreground">
                            ×{item.quantity} {ITEM_UNIT_LABELS[item.unit]}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <Money
                            value={item.subtotal}
                            className="text-xs text-foreground"
                            mutedClassName="text-[10px]"
                          />
                          {item.price_snapshot !== null ? (
                            <span className="ml-1.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                              {CURRENCY_LABELS[item.currency_snapshot]}
                            </span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.note ? (
                    <p className="text-[11px] text-muted-foreground">
                      Catatan pemohon: {order.note}
                    </p>
                  ) : null}

                  {order.rejection_reason ? (
                    <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-[11px] leading-relaxed text-status-rejected">
                      Alasan penolakan: {order.rejection_reason}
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
              permintaan
            </p>
            <Pagination
              page={result.page}
              totalPages={result.totalPages}
              makeHref={(target) => buildUrl({ tab, page: target })}
              label="permintaan"
            />
          </div>
        </div>
      )}
    </div>
  );
}
