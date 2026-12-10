import type { Metadata } from "next";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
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
import { OrderDialog } from "@/components/orders/order-dialog";
import { DepositDialog } from "@/components/deposits/deposit-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterForm } from "@/components/ui/filter-form";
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
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ItemThumb
                        imagePath={item.image_path}
                        categoryName={item.category_name}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {item.name}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                          {item.category_name ?? "Tanpa kategori"}
                          {item.subcategory ? ` · ${item.subcategory}` : ""}
                        </p>
                      </div>
                    </div>
                    <StockBadge status={item.stock_status} />
                  </div>

                  <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {item.is_sellable ? "Harga jual" : "Harga setor"}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Money
                          value={
                            item.is_sellable
                              ? item.sell_price
                              : item.deposit_price
                          }
                          className="text-sm font-semibold text-gold"
                          mutedClassName="text-xs"
                        />
                        {item.is_sellable && item.sell_price !== null ? (
                          <span className="rounded border border-border/70 px-1.5 py-0.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                            {CURRENCY_LABELS[item.currency]}
                          </span>
                        ) : null}
                        {!item.is_sellable ? (
                          <span className="text-[9px] tracking-wide text-muted-foreground uppercase">
                            / {ITEM_UNIT_LABELS[item.unit]}
                          </span>
                        ) : null}
                      </span>
                    </div>

                    {item.pack_contents ? (
                      <p className="text-[11px] text-muted-foreground">
                        Isi: {item.pack_contents}
                      </p>
                    ) : null}

                    <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                      <div>
                        <p className="text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
                          Stok
                        </p>
                        <p className="tnum text-xl leading-tight font-semibold text-foreground">
                          {item.available_pcs}{" "}
                          <span className="text-[11px] font-normal text-muted-foreground">
                            Pcs
                          </span>
                        </p>
                        {item.pack_size > 1 ? (
                          <p className="text-[10px] text-muted-foreground">
                            = {item.available_stock}{" "}
                            {ITEM_UNIT_LABELS[item.unit].toLowerCase()}
                          </p>
                        ) : null}
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-muted-foreground">
                          Min. {item.min_stock}
                        </p>
                        {!item.is_sellable ? (
                          <span className="mt-1 inline-block rounded border border-gold/25 bg-gold/8 px-1.5 py-0.5 text-[9px] tracking-wide text-gold uppercase">
                            Barang setoran
                          </span>
                        ) : item.requires_deposit ? (
                          <span className="mt-1 inline-block rounded border border-gold/25 bg-gold/8 px-1.5 py-0.5 text-[9px] tracking-wide text-gold uppercase">
                            Wajib setor
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="border-t border-border/50 pt-3">
                      {item.is_sellable ? (
                        <OrderDialog
                          item={{
                            id: item.id,
                            name: item.name,
                            unit: item.unit,
                            available_stock: item.available_stock,
                            sell_price: item.sell_price,
                            currency: item.currency,
                          }}
                          trigger={
                            <Button
                              type="button"
                              size="sm"
                              disabled={item.available_stock <= 0}
                              className="h-8 w-full gap-1.5 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
                            >
                              <ArrowUpFromLine className="size-3.5" />
                              {item.available_stock > 0
                                ? "Ambil dari brankas"
                                : "Stok habis"}
                            </Button>
                          }
                        />
                      ) : (
                        <DepositDialog
                          item={{
                            id: item.id,
                            name: item.name,
                            unit: item.unit,
                            deposit_price: item.deposit_price,
                          }}
                          trigger={
                            <Button
                              type="button"
                              size="sm"
                              disabled={item.deposit_price === null}
                              className="h-8 w-full gap-1.5 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
                            >
                              <ArrowDownToLine className="size-3.5" />
                              {item.deposit_price === null
                                ? "Harga setor kosong"
                                : "Setor ke brankas"}
                            </Button>
                          }
                        />
                      )}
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
