import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock3,
  PackageOpen,
  XCircle,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listPreorderQueue } from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, getInitials } from "@/lib/utils";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/types";

export const metadata: Metadata = { title: "Daftar PO" };

const FILTERS: { value: OrderStatus | "all"; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "menunggu", label: "Menunggu" },
  { value: "disetujui", label: "Disetujui" },
  { value: "selesai", label: "Selesai" },
  { value: "ditolak", label: "Ditolak" },
];

const STATUSES = FILTERS.map((filter) => filter.value);

interface PreorderListPageProps {
  searchParams: Promise<{ status?: string; page?: string }>;
}

export default async function PreorderListPage({
  searchParams,
}: PreorderListPageProps) {
  await requireActiveMember();
  const params = await searchParams;

  const status = STATUSES.includes(params.status as OrderStatus | "all")
    ? (params.status as OrderStatus | "all")
    : "all";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const result = await listPreorderQueue({ status, page, perPage: 15 });

  const makeHref = (target: number) => {
    const search = new URLSearchParams();
    if (status !== "all") search.set("status", status);
    if (target > 1) search.set("page", String(target));
    const query = search.toString();
    return query ? `/po/daftar?${query}` : "/po/daftar";
  };

  const summary = result.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Preorder Senjata"
        title="Daftar PO"
        description="Siapa memesan apa, dan sudah sampai mana prosesnya."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-[10px] text-status-pending"
            >
              <Clock3 className="size-3" />
              {summary.pending} menunggu
            </Badge>
            <Badge
              variant="outline"
              className="gap-1.5 border-status-approved/30 bg-status-approved/10 px-2.5 py-1 text-[10px] text-status-approved"
            >
              <CheckCircle2 className="size-3" />
              {summary.approved} disetujui
            </Badge>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/po">
                <ArrowLeft className="size-3.5 text-gold" />
                Kembali ke etalase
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
              filter.value === "all"
                ? "/po/daftar"
                : `/po/daftar?status=${filter.value}`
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
                status === "all"
                  ? "Belum ada preorder"
                  : "Tidak ada PO pada filter ini"
              }
              description={
                status === "all"
                  ? "Buka etalase Withdraw Prepare, pilih tab Preorder Senjata, lalu ajukan permintaan."
                  : undefined
              }
              action={
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link href="/po">
                    <PackageOpen className="size-3.5 text-gold" />
                    Buka Withdraw Prepare
                  </Link>
                </Button>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((row) => {
            const isOpen =
              row.status === "menunggu" ||
              row.status === "disetujui" ||
              row.status === "selesai";

            return (
              <Card key={row.order_id} className="surface-panel border-gold/12">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Avatar className="size-9 border border-gold/20">
                        <AvatarFallback className="bg-gold/10 text-xs font-semibold text-gold">
                          {getInitials(row.ic_name || row.username)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-medium text-foreground">
                            {row.ic_name || row.username}
                          </p>
                          <StatusBadge
                            status={row.status}
                            label={ORDER_STATUS_LABELS[row.status]}
                          />
                          <Badge
                            variant="outline"
                            className="border-gold/40 bg-gold/12 text-[9px] font-semibold tracking-wide text-gold uppercase"
                          >
                            PO
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          @{row.username} · {formatDateTime(row.created_at)} · #
                          {row.order_id.slice(0, 8).toUpperCase()}
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                        Nilai
                      </p>
                      <Money
                        value={row.total_bersih}
                        className="text-sm font-semibold text-gold"
                      />
                      {row.total_kotor > 0 ? (
                        <p className="text-[11px] text-rose-300">
                          <Money
                            value={row.total_kotor}
                            className="text-[11px] text-rose-300"
                            mutedClassName="text-[10px]"
                          />{" "}
                          Merah
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="rounded-md border border-border/60 bg-background/25 px-3 py-2">
                    <p className="mb-1 text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                      Pesanan · {row.total_quantity} pcs
                    </p>
                    <ul className="space-y-1">
                      {row.items.map((item, index) => (
                        <li
                          key={`${row.order_id}-${index}`}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-foreground">
                            {item.item_name}
                          </span>
                          <span className="tnum shrink-0 text-muted-foreground">
                            {item.quantity} {item.unit}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {row.note ? (
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Catatan: {row.note}
                    </p>
                  ) : null}

                  {row.rejection_reason ? (
                    <p className="flex items-start gap-1.5 text-[11px] text-status-rejected">
                      <XCircle className="mt-0.5 size-3.5 shrink-0" />
                      {row.rejection_reason}
                    </p>
                  ) : null}

                  {isOpen && row.status !== "menunggu" ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-status-approved">
                      <CheckCircle2 className="size-3.5" />
                      Sudah diproses
                      {row.decided_at
                        ? ` · ${formatDateTime(row.decided_at)}`
                        : ""}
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
              PO
            </p>
            <Pagination
              page={result.page}
              totalPages={result.totalPages}
              makeHref={makeHref}
              label="PO"
            />
          </div>
        </div>
      )}
    </div>
  );
}
