import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Package,
  PackageX,
  Search,
  Wallet,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import {
  getCatalogSummary,
  listCatalog,
  listCategories,
  type CatalogSort,
} from "@/services/inventory";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { StockBadge } from "@/components/inventory/stock-badge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  type StockStatus,
} from "@/types";

export const metadata: Metadata = { title: "Brankas" };

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "Semua stok" },
  { value: "tersedia", label: "Tersedia" },
  { value: "menipis", label: "Menipis" },
  { value: "habis", label: "Habis" },
];

const SORT_OPTIONS: { value: CatalogSort; label: string }[] = [
  { value: "nama", label: "Urut nama" },
  { value: "harga", label: "Urut harga" },
  { value: "stok", label: "Urut stok terbanyak" },
];

interface BrankasPageProps {
  searchParams: Promise<{
    q?: string;
    kategori?: string;
    status?: string;
    urut?: string;
    page?: string;
  }>;
}

function buildUrl(params: {
  q?: string;
  kategori?: string;
  status?: string;
  urut?: string;
  page?: number;
}) {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.kategori) search.set("kategori", params.kategori);
  if (params.status && params.status !== "all") search.set("status", params.status);
  if (params.urut && params.urut !== "nama") search.set("urut", params.urut);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/brankas?${query}` : "/brankas";
}

export default async function BrankasPage({ searchParams }: BrankasPageProps) {
  await requireActiveMember();
  const params = await searchParams;

  const q = params.q?.trim() ?? "";
  const status = STATUS_OPTIONS.some((option) => option.value === params.status)
    ? (params.status as StockStatus | "all")
    : "all";
  const sort = SORT_OPTIONS.some((option) => option.value === params.urut)
    ? (params.urut as CatalogSort)
    : "nama";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [categories, summary, result] = await Promise.all([
    listCategories(),
    getCatalogSummary(),
    listCatalog({
      search: q,
      categoryId: params.kategori,
      status,
      sort,
      page,
      perPage: 24,
    }),
  ]);

  const hasFilters = Boolean(q || params.kategori || status !== "all" || sort !== "nama");

  const stats = [
    {
      label: "Total barang",
      value: summary.totalItems,
      icon: Boxes,
      tone: "text-gold",
    },
    {
      label: "Tersedia",
      value: summary.tersedia,
      icon: Package,
      tone: "text-status-approved",
    },
    {
      label: "Menipis",
      value: summary.menipis,
      icon: AlertTriangle,
      tone: "text-status-pending",
    },
    {
      label: "Habis",
      value: summary.habis,
      icon: PackageX,
      tone: "text-status-rejected",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brankas Barang"
        title="Brankas"
        description="Isi brankas yang tercatat. Stok dihitung dari riwayat pergerakan yang tidak dapat diubah."
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] text-gold"
          >
            <Wallet className="size-3" />
            Nilai stok{" "}
            <Money value={summary.totalValue} className="text-[10px] font-semibold" />
          </Badge>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label} className="surface-panel border-gold/12">
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div>
                <p className="text-[10px] tracking-[0.2em] text-muted-foreground uppercase">
                  {stat.label}
                </p>
                <p className="tnum mt-1 text-2xl font-semibold text-foreground">
                  {stat.value}
                </p>
              </div>
              <stat.icon className={`size-7 opacity-70 ${stat.tone}`} />
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="surface-panel border-gold/15">
        <CardContent className="space-y-4">
          <form
            method="get"
            action="/brankas"
            className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto]"
          >
            <div className="relative min-w-0">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                defaultValue={q}
                placeholder="Cari nama barang atau sub-kategori…"
                className="h-9 pl-9"
                aria-label="Cari barang"
              />
            </div>

            <select
              name="kategori"
              defaultValue={params.kategori ?? ""}
              aria-label="Filter kategori"
              className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="">Semua kategori</option>
              {categories.items.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>

            <select
              name="status"
              defaultValue={status}
              aria-label="Filter status stok"
              className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              name="urut"
              defaultValue={sort}
              aria-label="Urutkan"
              className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <div className="flex gap-2">
              <Button type="submit" variant="outline" size="sm" className="h-9">
                Terapkan
              </Button>
              {hasFilters ? (
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="h-9 text-muted-foreground"
                >
                  <Link href="/brankas">Reset</Link>
                </Button>
              ) : null}
            </div>
          </form>

          {result.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {result.error}
            </div>
          ) : result.items.length === 0 ? (
            <EmptyState
              icon={Package}
              title={
                hasFilters
                  ? "Tidak ada barang yang cocok"
                  : "Brankas masih kosong"
              }
              description={
                hasFilters
                  ? "Coba ubah kata kunci, kategori, atau filter stok."
                  : "Barang akan muncul di sini setelah ditambahkan lewat menu Kelola Barang."
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {result.items.map((item) => (
                <article
                  key={item.id}
                  className="group relative flex flex-col overflow-hidden rounded-xl border border-border/70 bg-background/30 transition-colors hover:border-gold/35"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-border/60 px-4 pt-3.5 pb-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {item.name}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                        {item.category_name ?? "Tanpa kategori"}
                        {item.subcategory ? ` · ${item.subcategory}` : ""}
                      </p>
                    </div>
                    <StockBadge status={item.stock_status} />
                  </div>

                  <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">Harga jual</span>
                      <span className="flex items-center gap-1.5">
                        <Money
                          value={item.sell_price}
                          className="text-sm font-semibold text-gold"
                          mutedClassName="text-xs"
                        />
                        {item.sell_price !== null ? (
                          <span className="rounded border border-border/70 px-1.5 py-0.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                            {CURRENCY_LABELS[item.currency]}
                          </span>
                        ) : null}
                      </span>
                    </div>

                    {item.pack_contents ? (
                      <p className="text-[11px] text-muted-foreground">
                        Isi: {item.pack_contents}
                      </p>
                    ) : null}

                    <div className="mt-auto flex items-end justify-between gap-2 border-t border-border/50 pt-3">
                      <div>
                        <p className="text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                          Stok
                        </p>
                        <p className="tnum text-xl leading-tight font-semibold text-foreground">
                          {item.available_stock}{" "}
                          <span className="text-[11px] font-normal text-muted-foreground">
                            {ITEM_UNIT_LABELS[item.unit]}
                          </span>
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-muted-foreground">
                          Min. {item.min_stock}
                        </p>
                        {item.requires_deposit ? (
                          <span className="mt-1 inline-block rounded border border-gold/25 bg-gold/8 px-1.5 py-0.5 text-[9px] tracking-wide text-gold uppercase">
                            Wajib setor
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {result.items.length > 0 ? (
            <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11px] text-muted-foreground">
                Menampilkan{" "}
                <span className="tnum font-medium text-foreground">
                  {result.items.length}
                </span>{" "}
                dari{" "}
                <span className="tnum font-medium text-foreground">
                  {result.total}
                </span>{" "}
                barang
              </p>
              <Pagination
                page={result.page}
                totalPages={result.totalPages}
                makeHref={(target) =>
                  buildUrl({
                    q,
                    kategori: params.kategori,
                    status,
                    urut: sort,
                    page: target,
                  })
                }
                label="barang"
              />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
