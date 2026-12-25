import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Hammer,
  Package,
  PackageX,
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
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterForm } from "@/components/ui/filter-form";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportButton } from "@/components/ui/export-button";
import { Badge } from "@/components/ui/badge";
import { type StockStatus } from "@/types";
import { formatNumber } from "@/lib/utils";
import { packEquivalent, priceUnitLabel } from "@/lib/stock";
import { staggerStyle } from "@/lib/stagger";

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
      excludeBundles: true,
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
        description="Stok barang yang tercatat di brankas."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-xs text-gold"
            >
              <Wallet className="size-3.5" />
              Nilai stok{" "}
              <Money value={summary.totalValue} className="text-xs font-semibold" />
            </Badge>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
            >
              <Link href="/order">
                <ArrowLeftRight className="size-4 text-gold" />
                Deposit/Withdraw
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
            >
              <Link href="/crafting">
                <Hammer className="size-4 text-gold" />
                Crafting
              </Link>
            </Button>
            <ExportButton
              dataset="stok"
              params={{ q, kategori: params.kategori }}
              className="h-8 text-xs"
            />
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat, index) => (
          <Card
            key={stat.label}
            style={staggerStyle(index)}
            className="surface-panel stat-panel hover-lift stagger-item border-gold/12"
          >
            <CardContent className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-[11px] tracking-[0.2em] text-muted-foreground uppercase">
                  {stat.label}
                </p>
                <p className="tnum mt-1 text-2xl font-semibold text-foreground">
                  {stat.value}
                </p>
              </div>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gold/20 bg-gold/8">
                <stat.icon className={`size-5 ${stat.tone}`} />
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="surface-panel border-gold/15">
        <CardContent className="space-y-4">
          <FilterForm
            action="/brankas"
            resetHref="/brankas"
            showReset={hasFilters}
            fields={[
              {
                kind: "search",
                name: "q",
                label: "Cari barang",
                placeholder: "Cari nama barang atau sub-kategori…",
                defaultValue: q,
              },
              {
                kind: "select",
                name: "kategori",
                label: "Filter kategori",
                defaultValue: params.kategori ?? "",
                options: [
                  { value: "", label: "Semua kategori" },
                  ...categories.items.map((category) => ({
                    value: category.id,
                    label: category.name,
                  })),
                ],
              },
              {
                kind: "select",
                name: "status",
                label: "Filter status stok",
                defaultValue: status,
                omit: ["all"],
                options: STATUS_OPTIONS,
              },
              {
                kind: "select",
                name: "urut",
                label: "Urutkan",
                defaultValue: sort,
                omit: ["nama"],
                options: SORT_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                })),
              },
            ]}
          />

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
                  ? "Coba ubah kata kunci atau filter."
                  : "Barang muncul setelah ditambahkan lewat Kelola Barang."
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {result.items.map((item, index) => (
                <article
                  key={item.id}
                  style={staggerStyle(index)}
                  className="stagger-item hover-lift group relative flex flex-col overflow-hidden rounded-xl border border-border/70 bg-background/30 transition-colors hover:border-gold/35"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-border/60 px-4 pt-3.5 pb-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ItemThumb
                        imagePath={item.image_path}
                        categoryName={item.category_name}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {item.name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                          {item.category_name ?? "Tanpa kategori"}
                          {item.subcategory ? ` · ${item.subcategory}` : ""}
                        </p>
                      </div>
                    </div>
                    <StockBadge status={item.stock_status} />
                  </div>

                  <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
                    <div className="space-y-1.5 text-sm">
                      {!item.is_sellable ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-muted-foreground">Deposit</span>
                          <span className="flex items-baseline gap-1">
                            <Money
                              value={item.deposit_price}
                              className="font-semibold text-gold"
                              mutedClassName="text-sm"
                            />
                            <span className="text-xs text-muted-foreground">
                              /{priceUnitLabel(item.unit)}
                            </span>
                          </span>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-md border border-gold/20 bg-gold/[0.05] px-2 py-1.5">
                            <p className="text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
                              Putih
                            </p>
                            <Money
                              value={item.sell_price}
                              className="text-sm font-semibold text-gold"
                              mutedClassName="text-sm"
                            />
                          </div>
                          <div className="rounded-md border border-rose-400/20 bg-rose-400/[0.05] px-2 py-1.5">
                            <p className="text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
                              Merah
                            </p>
                            <Money
                              value={item.sell_price_kotor}
                              className="text-sm font-semibold text-rose-300"
                              mutedClassName="text-sm"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {item.pack_contents ? (
                      <p className="text-xs text-muted-foreground">
                        Isi: {item.pack_contents}
                      </p>
                    ) : null}

                    <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                      <div>
                        <p className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
                          Stok
                        </p>
                        <p className="tnum text-xl leading-tight font-semibold text-foreground">
                          {formatNumber(item.available_pcs)}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            Pcs
                          </span>
                        </p>
                        {item.pack_size > 1 ? (
                          <p className="text-xs text-muted-foreground">
                            = {formatNumber(packEquivalent(item.available_stock, item.pack_size))}{" "}
                            {priceUnitLabel(item.unit).toLowerCase()}
                          </p>
                        ) : null}
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">
                          Min. {formatNumber(item.min_stock)}
                        </p>
                        {!item.is_sellable ? (
                          <span className="mt-1 inline-block rounded border border-gold/30 bg-gold/10 px-1.5 py-0.5 text-[11px] tracking-wide text-gold uppercase">
                            Khusus deposit
                          </span>
                        ) : item.requires_deposit ? (
                          <span className="mt-1 inline-block rounded border border-gold/30 bg-gold/10 px-1.5 py-0.5 text-[11px] tracking-wide text-gold uppercase">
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
              <p className="text-xs text-muted-foreground">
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
