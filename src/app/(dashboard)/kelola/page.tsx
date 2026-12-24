import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  FolderTree,
  History,
  Package,
  Pencil,
  Plus,
} from "lucide-react";
import { requireAnyPermission } from "@/lib/permissions";
import {
  listCatalog,
  listCategories,
  listStockMovements,
} from "@/services/inventory";
import { PageHeader } from "@/components/layout/page-header";
import { StockBadge } from "@/components/inventory/stock-badge";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { ItemFormDialog } from "@/components/inventory/item-form-dialog";
import { RestockDialog } from "@/components/inventory/restock-dialog";
import { CategoryFormDialog } from "@/components/inventory/category-form-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterForm } from "@/components/ui/filter-form";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { staggerStyle } from "@/lib/stagger";
import {
  packEquivalent,
  priceUnitLabel,
  STOCK_UNIT_LABEL,
} from "@/lib/stock";
import {
  STOCK_MOVEMENT_LABELS,
  type StockMovementType,
} from "@/types";

export const metadata: Metadata = { title: "Kelola Barang" };

type Tab = "barang" | "kategori" | "riwayat";

const TABS: { value: Tab; label: string; icon: typeof Package }[] = [
  { value: "barang", label: "Barang", icon: Package },
  { value: "kategori", label: "Kategori", icon: FolderTree },
  { value: "riwayat", label: "Riwayat Stok", icon: History },
];

const MOVEMENT_STYLES: Record<StockMovementType, string> = {
  restock: "border-status-approved/35 bg-status-approved/12 text-status-approved",
  koreksi: "border-status-pending/35 bg-status-pending/12 text-status-pending",
  order: "border-status-completed/35 bg-status-completed/12 text-status-completed",
  setoran: "border-gold/30 bg-gold/10 text-gold",
  crafting_withdraw:
    "border-rose-400/30 bg-rose-400/10 text-rose-300",
  crafting_deposit:
    "border-status-approved/35 bg-status-approved/12 text-status-approved",
  business_out: "border-rose-400/30 bg-rose-400/10 text-rose-300",
  business_in:
    "border-status-approved/35 bg-status-approved/12 text-status-approved",
};

interface KelolaPageProps {
  searchParams: Promise<{
    tab?: string;
    q?: string;
    kategori?: string;
  }>;
}

function buildUrl(params: { tab: Tab; q?: string; kategori?: string }) {
  const search = new URLSearchParams({ tab: params.tab });
  if (params.q) search.set("q", params.q);
  if (params.kategori) search.set("kategori", params.kategori);
  return `/kelola?${search.toString()}`;
}

export default async function KelolaPage({ searchParams }: KelolaPageProps) {
  const current = await requireAnyPermission([
    "catalog.manage",
    "inventory.manage",
  ]);
  const params = await searchParams;

  const tab: Tab = TABS.some((item) => item.value === params.tab)
    ? (params.tab as Tab)
    : "barang";
  const q = params.q?.trim() ?? "";

  const canManageCatalog =
    current.isOyabun || current.permissions.includes("catalog.manage");
  const canManageStock =
    current.isOyabun || current.permissions.includes("inventory.manage");

  const [categories, items, movements] = await Promise.all([
    listCategories({ includeInactive: true }),
    listCatalog({
      search: q,
      categoryId: params.kategori,
      includeInactive: true,
      sort: "nama",
      page: 1,
      perPage: 200,
    }),
    listStockMovements({ limit: 80 }),
  ]);

  const itemCountByCategory = new Map<string, number>();
  for (const item of items.items) {
    itemCountByCategory.set(
      item.category_id,
      (itemCountByCategory.get(item.category_id) ?? 0) + 1
    );
  }

  const hasFilters = Boolean(q || params.kategori);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Kelola Barang & Restock"
        title="Kelola Barang"
        description="Katalog, harga, dan pergerakan stok."
        actions={
          canManageCatalog ? (
            <ItemFormDialog
              categories={categories.items.filter((category) => category.is_active)}
              trigger={
                <Button
                  size="sm"
                  className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                >
                  <Plus className="size-4" />
                  Tambah Barang
                </Button>
              }
            />
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {TABS.map((item) => (
          <Link
            key={item.value}
            href={buildUrl({ tab: item.value, q, kategori: params.kategori })}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === item.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="size-4" />
            {item.label}
          </Link>
        ))}
      </div>

      {tab === "barang" ? (
        <Card className="surface-panel border-gold/15">
          <CardContent className="space-y-4">
            <FilterForm
              action="/kelola"
              resetHref="/kelola?tab=barang"
              showReset={hasFilters}
              baseParams={{ tab: "barang" }}
              fields={[
                {
                  kind: "search",
                  name: "q",
                  label: "Cari barang",
                  placeholder: "Cari nama barang…",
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
              ]}
            />

            {items.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {items.error}
              </div>
            ) : items.items.length === 0 ? (
              <EmptyState
                icon={Package}
                title={hasFilters ? "Tidak ada barang yang cocok" : "Belum ada barang"}
                description={
                  hasFilters
                    ? "Coba ubah kata kunci atau kategori."
                    : "Tambahkan barang pertama."
                }
              />
            ) : (
              <>
                <div className="hidden overflow-x-auto lg:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-border/70 hover:bg-transparent">
                        <TableHead>Barang</TableHead>
                        <TableHead>Kategori</TableHead>
                        <TableHead className="text-right">Harga</TableHead>
                        <TableHead className="text-right">Stok</TableHead>
                        <TableHead className="text-right">Min.</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.items.map((item) => (
                        <TableRow key={item.id} className="border-border/50">
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              <ItemThumb
                                imagePath={item.image_path}
                                categoryName={item.category_name}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium text-foreground">
                                    {item.name}
                                  </span>
                                  {!item.is_active ? (
                                    <Badge
                                      variant="outline"
                                      className="border-border text-xs text-muted-foreground"
                                    >
                                      Nonaktif
                                    </Badge>
                                  ) : null}
                                  {!item.is_sellable ? (
                                    <Badge
                                      variant="outline"
                                      className="border-gold/30 bg-gold/8 text-xs text-gold"
                                    >
                                      Deposit
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {item.subcategory ?? priceUnitLabel(item.unit)}
                                  {item.pack_contents
                                    ? ` · ${item.pack_contents}`
                                    : ""}
                                </p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {item.category_name ?? "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            {item.is_sellable ? (
                              <div className="space-y-0.5">
                                <p className="flex items-center justify-end gap-1">
                                  <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                    Putih
                                  </span>
                                  <Money
                                    value={item.sell_price}
                                    className="text-xs font-medium text-gold"
                                    mutedClassName="text-xs"
                                  />
                                </p>
                                <p className="flex items-center justify-end gap-1">
                                  <span className="text-[11px] tracking-wide text-muted-foreground uppercase">
                                    Merah
                                  </span>
                                  <Money
                                    value={item.sell_price_kotor}
                                    className="text-xs font-medium text-rose-300"
                                    mutedClassName="text-xs"
                                  />
                                </p>
                              </div>
                            ) : (
                              <>
                                <Money
                                  value={item.deposit_price}
                                  className="text-xs font-medium text-gold"
                                  mutedClassName="text-xs"
                                />
                                <p className="text-xs text-muted-foreground">
                                  Harga deposit
                                </p>
                              </>
                            )}
                          </TableCell>
                          <TableCell className="tnum text-right text-sm font-semibold text-foreground">
                            {item.is_bundle ? (
                              item.bundle_kind === "withdraw" ? (
                                <>
                                  {formatNumber(item.bundle_available ?? 0)}{" "}
                                  <span className="text-xs font-normal text-muted-foreground">
                                    paket
                                  </span>
                                  <p className="text-xs font-normal text-muted-foreground">
                                    dari stok komponen
                                  </p>
                                </>
                              ) : (
                                <span className="text-xs font-normal text-muted-foreground">
                                  paket setoran
                                </span>
                              )
                            ) : (
                              <>
                                {formatNumber(item.physical_stock)}{" "}
                                <span className="text-xs font-normal text-muted-foreground">
                                  {STOCK_UNIT_LABEL}
                                </span>
                                {item.pack_size > 1 ? (
                                  <p className="text-xs font-normal text-muted-foreground">
                                    ≈ {formatNumber(packEquivalent(item.physical_stock, item.pack_size))}{" "}
                                    {priceUnitLabel(item.unit).toLowerCase()}
                                  </p>
                                ) : null}
                              </>
                            )}
                          </TableCell>
                          <TableCell className="tnum text-right text-xs text-muted-foreground">
                            {item.min_stock}
                          </TableCell>
                          <TableCell>
                            <StockBadge status={item.stock_status} />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              {canManageStock && !item.is_bundle ? (
                                <RestockDialog
                                  item={{
                                    id: item.id,
                                    name: item.name,
                                    unit: item.unit,
                                    physical_stock: item.physical_stock,
                                  }}
                                  trigger={
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8 gap-1 text-xs"
                                    >
                                      <Boxes className="size-4" />
                                      Stok
                                    </Button>
                                  }
                                />
                              ) : null}
                              {canManageCatalog ? (
                                <ItemFormDialog
                                  categories={categories.items}
                                  item={item}
                                  trigger={
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 gap-1 text-xs text-muted-foreground"
                                    >
                                      <Pencil className="size-4" />
                                      Ubah
                                    </Button>
                                  }
                                />
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="space-y-3 lg:hidden">
                  {items.items.map((item, index) => (
                    <div
                      key={item.id}
                      style={staggerStyle(index)}
                      className="stagger-item rounded-lg border border-border/70 bg-background/25 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <ItemThumb
                            imagePath={item.image_path}
                            categoryName={item.category_name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {item.name}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {item.category_name ?? "—"}
                              {item.subcategory ? ` · ${item.subcategory}` : ""}
                              {item.is_bundle
                                ? item.bundle_kind === "withdraw"
                                  ? " · Paket ambil"
                                  : " · Paket setoran"
                                : !item.is_sellable
                                  ? " · Khusus deposit"
                                  : ""}
                            </p>
                          </div>
                        </div>
                        <StockBadge status={item.stock_status} />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          {item.is_bundle ? (
                            item.bundle_kind === "withdraw" ? (
                              <>
                                Tersedia{" "}
                                <span className="tnum font-medium text-foreground">
                                  {formatNumber(item.bundle_available ?? 0)} paket
                                </span>{" "}
                                · dari stok komponen
                              </>
                            ) : (
                              <>Stok masuk sebagai komponen saat setoran diverifikasi</>
                            )
                          ) : (
                            <>
                              Stok{" "}
                              <span className="tnum font-medium text-foreground">
                                {formatNumber(item.physical_stock)} {STOCK_UNIT_LABEL}
                              </span>
                              {item.pack_size > 1
                                ? ` (≈ ${formatNumber(packEquivalent(item.physical_stock, item.pack_size))} ${priceUnitLabel(item.unit).toLowerCase()})`
                                : ""}{" "}
                              · min {formatNumber(item.min_stock)} {STOCK_UNIT_LABEL}
                            </>
                          )}
                        </span>
                        <Money
                          value={
                            item.is_sellable
                              ? item.sell_price ?? item.sell_price_kotor
                              : item.deposit_price
                          }
                          className="text-xs font-medium text-gold"
                          mutedClassName="text-xs"
                        />
                      </div>
                      <div className="mt-3 flex justify-end gap-1.5 border-t border-border/60 pt-2.5">
                        {canManageStock && !item.is_bundle ? (
                          <RestockDialog
                            item={{
                              id: item.id,
                              name: item.name,
                              unit: item.unit,
                              physical_stock: item.physical_stock,
                            }}
                            trigger={
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1 text-xs"
                              >
                                <Boxes className="size-4" />
                                Stok
                              </Button>
                            }
                          />
                        ) : null}
                        {canManageCatalog ? (
                          <ItemFormDialog
                            categories={categories.items}
                            item={item}
                            trigger={
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 text-xs text-muted-foreground"
                              >
                                <Pencil className="size-4" />
                                Ubah
                              </Button>
                            }
                          />
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <p className="border-t border-border/60 pt-3 text-xs text-muted-foreground">
              Total{" "}
              <span className="tnum font-medium text-foreground">
                {items.total}
              </span>{" "}
              barang
              {!canManageCatalog
                ? " · Kamu hanya dapat mencatat pergerakan stok."
                : null}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {tab === "kategori" ? (
        <div className="space-y-4">
          {canManageCatalog ? (
            <div className="flex justify-end">
              <CategoryFormDialog
                trigger={
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                  >
                    <Plus className="size-4" />
                    Tambah Kategori
                  </Button>
                }
              />
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {categories.items.map((category, index) => (
              <Card
                key={category.id}
                style={staggerStyle(index)}
                className="surface-panel hover-lift stagger-item border-gold/12"
              >
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {category.name}
                      </p>
                      <p className="mt-0.5 text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                        {itemCountByCategory.get(category.id) ?? 0} barang
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className={
                        category.is_active
                          ? "border-status-approved/30 bg-status-approved/10 text-xs text-status-approved"
                          : "border-border text-xs text-muted-foreground"
                      }
                    >
                      {category.is_active ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </div>
                  <p className="min-h-[2.5rem] text-xs leading-relaxed text-muted-foreground">
                    {category.description || "Tanpa deskripsi."}
                  </p>
                  {canManageCatalog ? (
                    <div className="flex justify-end border-t border-border/60 pt-2.5">
                      <CategoryFormDialog
                        category={category}
                        trigger={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-1 text-xs text-muted-foreground"
                          >
                            <Pencil className="size-4" />
                            Ubah
                          </Button>
                        }
                      />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "riwayat" ? (
        <Card className="surface-panel border-gold/15">
          <CardContent className="space-y-4">
            {movements.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {movements.error}
              </div>
            ) : movements.items.length === 0 ? (
              <EmptyState
                icon={History}
                title="Belum ada pergerakan stok"
              />
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-border/70 hover:bg-transparent">
                        <TableHead>Waktu</TableHead>
                        <TableHead>Barang</TableHead>
                        <TableHead>Jenis</TableHead>
                        <TableHead className="text-right">Jumlah</TableHead>
                        <TableHead>Pelaku</TableHead>
                        <TableHead>Catatan</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {movements.items.map((movement) => (
                        <TableRow key={movement.id} className="border-border/50">
                          <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                            {formatDateTime(movement.created_at)}
                          </TableCell>
                          <TableCell className="text-xs font-medium text-foreground">
                            {movement.item_name ?? "—"}
                          </TableCell>
                          <TableCell>
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${MOVEMENT_STYLES[movement.movement_type]}`}
                            >
                              {STOCK_MOVEMENT_LABELS[movement.movement_type]}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <span
                              className={`tnum inline-flex items-center gap-0.5 text-xs font-semibold ${
                                movement.quantity > 0
                                  ? "text-status-approved"
                                  : "text-status-rejected"
                              }`}
                            >
                              {movement.quantity > 0 ? (
                                <ArrowUpRight className="size-3.5" />
                              ) : (
                                <ArrowDownRight className="size-3.5" />
                              )}
                              {movement.quantity > 0 ? "+" : ""}
                              {movement.quantity} {STOCK_UNIT_LABEL}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {movement.actor_name ?? "—"}
                          </TableCell>
                          <TableCell className="max-w-[260px] truncate text-xs text-muted-foreground">
                            {movement.note ?? "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="space-y-3 md:hidden">
                  {movements.items.map((movement) => (
                    <div
                      key={movement.id}
                      className="rounded-lg border border-border/70 bg-background/25 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {movement.item_name ?? "—"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(movement.created_at)}
                          </p>
                        </div>
                        <span
                          className={`tnum shrink-0 text-sm font-semibold ${
                            movement.quantity > 0
                              ? "text-status-approved"
                              : "text-status-rejected"
                          }`}
                        >
                          {movement.quantity > 0 ? "+" : ""}
                          {movement.quantity} {STOCK_UNIT_LABEL}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${MOVEMENT_STYLES[movement.movement_type]}`}
                        >
                          {STOCK_MOVEMENT_LABELS[movement.movement_type]}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {movement.actor_name ?? "—"}
                        </span>
                      </div>
                      {movement.note ? (
                        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                          {movement.note}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
