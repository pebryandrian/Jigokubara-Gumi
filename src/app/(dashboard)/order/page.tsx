import type { Metadata } from "next";
import Link from "next/link";
import { Clock3, Package, ShoppingBag, ShoppingCart } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listMyOrders } from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { CancelOrderButton } from "@/components/orders/cancel-order-button";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/utils";
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  ORDER_STATUS_LABELS,
  type OrderStatus,
} from "@/types";

export const metadata: Metadata = { title: "Order Saya" };

const FILTERS: { value: OrderStatus | "all"; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "menunggu", label: "Menunggu" },
  { value: "disetujui", label: "Disetujui" },
  { value: "selesai", label: "Selesai" },
  { value: "ditolak", label: "Ditolak" },
  { value: "dibatalkan", label: "Dibatalkan" },
];

interface OrderPageProps {
  searchParams: Promise<{ status?: string }>;
}

export default async function OrderPage({ searchParams }: OrderPageProps) {
  await requireActiveMember();
  const params = await searchParams;

  const status = FILTERS.some((filter) => filter.value === params.status)
    ? (params.status as OrderStatus | "all")
    : "all";

  const { items, error } = await listMyOrders({ status });
  const pendingCount = items.filter((order) => order.status === "menunggu").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Permintaan Barang"
        title="Order Saya"
        description="Ajukan permintaan barang dari brankas dan pantau statusnya. Stok dicadangkan selama order menunggu."
        actions={
          <div className="flex items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-[10px] text-status-pending"
              >
                <Clock3 className="size-3" />
                {pendingCount} menunggu
              </Badge>
            ) : null}
            <Button
              asChild
              size="sm"
              className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              <Link href="/brankas">
                <ShoppingCart className="size-3.5" />
                Lihat Brankas
              </Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {FILTERS.map((filter) => (
          <Link
            key={filter.value}
            href={
              filter.value === "all" ? "/order" : `/order?status=${filter.value}`
            }
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              status === filter.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
          {error}
        </div>
      ) : items.length === 0 ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            <EmptyState
              icon={ShoppingBag}
              title={
                status === "all"
                  ? "Belum ada order"
                  : `Tidak ada order berstatus ${ORDER_STATUS_LABELS[status as OrderStatus].toLowerCase()}`
              }
              description="Buka Brankas untuk melihat barang yang tersedia dan ajukan permintaan pertamamu."
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {items.map((order) => (
            <Card key={order.id} className="surface-panel border-gold/12">
              <CardContent className="space-y-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={order.status} />
                      <span className="text-[10px] text-muted-foreground">
                        {formatDateTime(order.created_at)}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-[10px] text-muted-foreground/70">
                      #{order.id.slice(0, 8).toUpperCase()}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                        Total
                      </p>
                      <div className="flex flex-col items-end">
                        <Money
                          value={order.total_bersih || null}
                          className="text-sm font-semibold text-gold"
                          mutedClassName="text-[10px]"
                        />
                        {order.total_kotor > 0 ? (
                          <span className="text-[10px] text-rose-300">
                            <Money
                              value={order.total_kotor}
                              className="text-[10px] font-medium"
                            />{" "}
                            Uang Merah
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {order.status === "menunggu" ? (
                      <CancelOrderButton orderId={order.id} />
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5 rounded-md border border-border/60 bg-background/25 p-3">
                  {(order.items ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Package className="size-3.5 shrink-0 text-gold/60" />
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
                    Catatan: {order.note}
                  </p>
                ) : null}

                {order.rejection_reason ? (
                  <p className="rounded-md border border-status-rejected/25 bg-status-rejected/8 px-3 py-2 text-[11px] leading-relaxed text-status-rejected">
                    Alasan penolakan: {order.rejection_reason}
                  </p>
                ) : null}

                {order.status === "disetujui" ? (
                  <p className="text-[11px] text-muted-foreground">
                    Sudah disetujui. Ambil barang di dalam game; Waka akan
                    menandai selesai setelah serah terima.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
