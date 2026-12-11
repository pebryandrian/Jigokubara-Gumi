import "server-only";

import { createClient } from "@/lib/supabase/server";
import type {
  Category,
  ItemStock,
  StockMovement,
  StockStatus,
} from "@/types";

export interface CatalogResult {
  items: ItemStock[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

export type CatalogSort = "nama" | "harga" | "stok";

function sanitizeSearch(value: string) {
  return value.replace(/[%,()"'\\]/g, "").trim();
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeItem(row: Record<string, unknown>): ItemStock {
  return {
    ...(row as unknown as ItemStock),
    sell_price: toNumber(row.sell_price),
    sell_price_kotor: toNumber(row.sell_price_kotor),
    deposit_price: toNumber(row.deposit_price),
    stock_value: toNumber(row.stock_value),
    physical_stock: Number(row.physical_stock ?? 0),
    reserved_stock: Number(row.reserved_stock ?? 0),
    available_stock: Number(row.available_stock ?? 0),
    pack_size: Math.max(1, Number(row.pack_size ?? 1)),
    physical_pcs: Number(row.physical_pcs ?? 0),
    reserved_pcs: Number(row.reserved_pcs ?? 0),
    available_pcs: Number(row.available_pcs ?? 0),
    is_bundle: Boolean(row.is_bundle),
  };
}

const ITEM_COLUMNS =
  "id, category_id, name, subcategory, unit, pack_contents, sell_price, sell_price_kotor, deposit_price, currency, min_stock, image_path, description, requires_deposit, is_sellable, is_active, sort_order, created_at, updated_at, physical_stock, reserved_stock, available_stock, pack_size, physical_pcs, reserved_pcs, available_pcs, stock_status, stock_value, is_bundle";

export async function listCategories(options?: {
  includeInactive?: boolean;
}): Promise<{ items: Category[]; error?: string }> {
  const supabase = await createClient();
  let query = supabase
    .from("categories")
    .select("id, name, description, sort_order, is_active, created_at, updated_at")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (!options?.includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;

  if (error) {
    return { items: [], error: "Kategori tidak dapat dimuat." };
  }

  return { items: (data ?? []) as Category[] };
}

export async function listCatalog(options: {
  search?: string;
  categoryId?: string;
  status?: StockStatus | "all";
  sort?: CatalogSort;
  includeInactive?: boolean;
  excludeBundles?: boolean;
  page?: number;
  perPage?: number;
}): Promise<CatalogResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 24;
  const from = (page - 1) * perPage;
  const search = sanitizeSearch(options.search ?? "");

  let query = supabase
    .from("item_stock")
    .select(ITEM_COLUMNS, { count: "exact" });

  if (!options.includeInactive) {
    query = query.eq("is_active", true);
  }

  if (options.excludeBundles) {
    query = query.eq("is_bundle", false);
  }

  if (options.categoryId) {
    query = query.eq("category_id", options.categoryId);
  }

  if (options.status && options.status !== "all") {
    query = query.eq("stock_status", options.status);
  }

  if (search) {
    query = query.or(`name.ilike.%${search}%,subcategory.ilike.%${search}%`);
  }

  switch (options.sort) {
    case "harga":
      query = query
        .order("sell_price", { ascending: true, nullsFirst: false })
        .order("name", { ascending: true });
      break;
    case "stok":
      query = query
        .order("available_stock", { ascending: false })
        .order("name", { ascending: true });
      break;
    default:
      query = query.order("sort_order", { ascending: true }).order("name", {
        ascending: true,
      });
  }

  const { data, count, error } = await query.range(from, from + perPage - 1);

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Katalog tidak dapat dimuat. Periksa koneksi database.",
    };
  }

  const categories = await listCategories({ includeInactive: true });
  const categoryNames = new Map(
    categories.items.map((category) => [category.id, category.name])
  );

  const items = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    ...normalizeItem(row),
    category_name: categoryNames.get(String(row.category_id)) ?? null,
  }));

  return {
    items,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

export async function getCatalogSummary() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("item_stock")
    .select("stock_status, stock_value, is_active, is_bundle");

  if (error || !data) {
    return {
      totalItems: 0,
      tersedia: 0,
      menipis: 0,
      habis: 0,
      totalValue: 0,
    };
  }

  const rows = data as {
    stock_status: StockStatus;
    stock_value: number | string | null;
    is_active: boolean;
    is_bundle: boolean;
  }[];
  const active = rows.filter((row) => row.is_active && !row.is_bundle);

  return {
    totalItems: active.length,
    tersedia: active.filter((row) => row.stock_status === "tersedia").length,
    menipis: active.filter((row) => row.stock_status === "menipis").length,
    habis: active.filter((row) => row.stock_status === "habis").length,
    totalValue: active.reduce(
      (sum, row) => sum + (toNumber(row.stock_value) ?? 0),
      0
    ),
  };
}

export async function listLowStockItems(limit = 5): Promise<ItemStock[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("item_stock")
    .select(ITEM_COLUMNS)
    .in("stock_status", ["menipis", "habis"])
    .eq("is_active", true)
    .eq("is_bundle", false)
    .order("available_stock", { ascending: true })
    .order("name", { ascending: true })
    .limit(Math.min(20, Math.max(1, limit)));

  if (error || !data) return [];

  const categories = await listCategories({ includeInactive: true });
  const categoryNames = new Map(
    categories.items.map((category) => [category.id, category.name])
  );

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    ...normalizeItem(row),
    category_name: categoryNames.get(String(row.category_id)) ?? null,
  }));
}

export async function listStockMovements(options?: {
  limit?: number;
  itemId?: string;
}): Promise<{ items: StockMovement[]; error?: string }> {  const supabase = await createClient();
  const limit = Math.min(200, Math.max(1, options?.limit ?? 60));

  let query = supabase
    .from("stock_movements")
    .select(
      "id, item_id, movement_type, quantity, reference_id, actor_id, note, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (options?.itemId) {
    query = query.eq("item_id", options.itemId);
  }

  const { data, error } = await query;

  if (error) {
    return { items: [], error: "Riwayat stok tidak dapat dimuat." };
  }

  const rows = (data ?? []) as StockMovement[];
  const itemIds = [...new Set(rows.map((row) => row.item_id))];
  const actorIds = [
    ...new Set(rows.map((row) => row.actor_id).filter(Boolean) as string[]),
  ];

  const [{ data: items }, { data: actors }] = await Promise.all([
    itemIds.length
      ? supabase.from("items").select("id, name").in("id", itemIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    actorIds.length
      ? supabase
          .from("active_member_directory")
          .select("id, ic_name, username")
          .in("id", actorIds)
      : Promise.resolve({
          data: [] as { id: string; ic_name: string; username: string }[],
        }),
  ]);

  const itemNames = new Map(
    ((items ?? []) as { id: string; name: string }[]).map((item) => [
      item.id,
      item.name,
    ])
  );
  const actorNames = new Map(
    (
      (actors ?? []) as { id: string; ic_name: string; username: string }[]
    ).map((actor) => [actor.id, actor.ic_name || actor.username])
  );

  return {
    items: rows.map((row) => ({
      ...row,
      item_name: itemNames.get(row.item_id) ?? null,
      actor_name: row.actor_id ? actorNames.get(row.actor_id) ?? null : null,
    })),
  };
}

// ------------------------------------------------------------
// Kesehatan katalog (Fase 8 — Master Data)
// Dipakai untuk menemukan barang yang harganya/gambarnya belum lengkap
// sehingga withdraw atau deposit gagal di tengah jalan.
// ------------------------------------------------------------
export interface CatalogHealth {
  totalItems: number;
  inactiveItems: number;
  missingSellPrice: number;
  missingSellPriceKotor: number;
  missingDepositPrice: number;
  missingImage: number;
  missingPriceExamples: string[];
}

export async function getCatalogHealth(): Promise<CatalogHealth> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("items")
    .select(
      "id, name, sell_price, sell_price_kotor, deposit_price, image_path, is_active, is_sellable"
    );

  if (error || !data) {
    return {
      totalItems: 0,
      inactiveItems: 0,
      missingSellPrice: 0,
      missingSellPriceKotor: 0,
      missingDepositPrice: 0,
      missingImage: 0,
      missingPriceExamples: [],
    };
  }

  const rows = data as {
    id: string;
    name: string;
    sell_price: number | string | null;
    sell_price_kotor: number | string | null;
    deposit_price: number | string | null;
    image_path: string | null;
    is_active: boolean;
    is_sellable: boolean;
  }[];

  const active = rows.filter((row) => row.is_active);
  const sellable = active.filter((row) => row.is_sellable);
  const depositable = active.filter((row) => !row.is_sellable);

  const missingSellPrice = sellable.filter(
    (row) => toNumber(row.sell_price) === null
  );
  const missingSellPriceKotor = sellable.filter(
    (row) => toNumber(row.sell_price_kotor) === null
  );
  const missingDepositPrice = depositable.filter(
    (row) => toNumber(row.deposit_price) === null
  );

  return {
    totalItems: active.length,
    inactiveItems: rows.length - active.length,
    missingSellPrice: missingSellPrice.length,
    missingSellPriceKotor: missingSellPriceKotor.length,
    missingDepositPrice: missingDepositPrice.length,
    missingImage: active.filter((row) => !row.image_path).length,
    missingPriceExamples: [
      ...missingSellPrice,
      ...missingDepositPrice,
    ]
      .slice(0, 6)
      .map((row) => row.name),
  };
}
