import "server-only";

import { createClient } from "@/lib/supabase/server";
import type {
  BusinessDeal,
  BusinessDealItem,
  BusinessStatus,
  ItemStock,
} from "@/types";
import { ITEM_COLUMNS } from "@/services/inventory";

const DEAL_COLUMNS =
  "id, partner_name, note, status, user_id, processed_by, decided_at, rejection_reason, created_at, updated_at, money_direction, money_currency, money_amount";

/** Dipakai bila migrasi 0042 (uang pada Bisnis) belum dijalankan. */
const DEAL_COLUMNS_LEGACY = DEAL_COLUMNS.replace(
  ", money_direction, money_currency, money_amount",
  ""
);

const ITEM_COLUMNS_FOR_DEAL =
  "id, deal_id, item_id, item_name, unit, direction, quantity, unit_price, created_at";

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeDeal(row: Record<string, unknown>): BusinessDeal {
  return {
    ...(row as unknown as BusinessDeal),
    partner_name: String(row.partner_name ?? ""),
    status: (row.status as BusinessStatus) ?? "menunggu",
    money_amount: toNullableNumber(row.money_amount),
    money_direction:
      (row.money_direction as BusinessDeal["money_direction"]) ?? null,
    money_currency:
      (row.money_currency as BusinessDeal["money_currency"]) ?? null,
  };
}

function normalizeItem(row: Record<string, unknown>): BusinessDealItem {
  return {
    ...(row as unknown as BusinessDealItem),
    quantity: toNumber(row.quantity),
    unit_price: toNullableNumber(row.unit_price),
  };
}

async function attachRequesters(
  rows: BusinessDeal[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<BusinessDeal[]> {
  if (rows.length === 0) return rows;

  const ids = [...new Set(rows.map((row) => row.user_id))];
  const { data } = await supabase
    .from("active_member_directory")
    .select("id, ic_name, username, rank_name")
    .in("id", ids);

  const directory = new Map(
    (
      (data ?? []) as {
        id: string;
        ic_name: string;
        username: string;
        rank_name: string | null;
      }[]
    ).map((row) => [row.id, row])
  );

  return rows.map((row) => {
    const profile = directory.get(row.user_id);
    return {
      ...row,
      requester: profile
        ? {
            ic_name: profile.ic_name,
            username: profile.username,
            rank_name: profile.rank_name,
          }
        : null,
    };
  });
}

async function attachItems(
  rows: BusinessDeal[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<BusinessDeal[]> {
  if (rows.length === 0) return rows;

  const { data } = await supabase
    .from("business_deal_items")
    .select(ITEM_COLUMNS_FOR_DEAL)
    .in(
      "deal_id",
      rows.map((row) => row.id)
    )
    .order("direction", { ascending: false })
    .order("item_name", { ascending: true });

  const itemRows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeItem
  );

  const itemIds = [...new Set(itemRows.map((row) => row.item_id))];
  const { data: images } = itemIds.length
    ? await supabase.from("items").select("id, image_path").in("id", itemIds)
    : { data: [] as { id: string; image_path: string | null }[] };

  const imageMap = new Map(
    ((images ?? []) as { id: string; image_path: string | null }[]).map(
      (row) => [row.id, row.image_path]
    )
  );

  const grouped = new Map<string, BusinessDealItem[]>();
  for (const row of itemRows) {
    const list = grouped.get(row.deal_id) ?? [];
    list.push({ ...row, item_image: imageMap.get(row.item_id) ?? null });
    grouped.set(row.deal_id, list);
  }

  return rows.map((row) => ({
    ...row,
    items: grouped.get(row.id) ?? [],
  }));
}

function isMissingTable(message: string | undefined, code?: string) {
  if (code === "42P01" || code === "PGRST205") return true;
  return Boolean(
    message && /does not exist|schema cache|tidak ada/i.test(message)
  );
}

export async function listMyBusinessDeals(options?: {
  status?: BusinessStatus | "all";
  limit?: number;
}): Promise<{ items: BusinessDeal[]; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { items: [], error: "Sesi tidak valid." };

  const build = (columns: string) => {
    let query = supabase
      .from("business_deals")
      .select(columns)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(options?.limit ?? 50);

    if (options?.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query;
  };

  let { data, error } = await build(DEAL_COLUMNS);

  // Kolom uang baru ada sejak migrasi 0042.
  if (error?.code === "42703") {
    ({ data, error } = await build(DEAL_COLUMNS_LEGACY));
  }

  if (error) {
    return {
      items: [],
      error: isMissingTable(error.message, error.code)
        ? "Fitur Bisnis belum aktif di database. Jalankan supabase/apply_all.sql di SQL Editor."
        : "Riwayat bisnis tidak dapat dimuat.",
    };
  }

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeDeal
  );

  return { items: await attachItems(rows, supabase) };
}

export interface BusinessDealListResult {
  items: BusinessDeal[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

export async function listBusinessDealsForReview(options: {
  status?: BusinessStatus | "all";
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<BusinessDealListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 15;
  const from = (page - 1) * perPage;

  const build = (columns: string) => {
    let query = supabase.from("business_deals").select(columns, {
      count: "exact" as const,
    });

    if (options.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query;
  };

  let { data, count, error } = await build(DEAL_COLUMNS)
    .order("created_at", { ascending: options.status === "menunggu" })
    .range(from, from + perPage - 1);

  // Kolom uang baru ada sejak migrasi 0042.
  if (error?.code === "42703") {
    ({ data, count, error } = await build(DEAL_COLUMNS_LEGACY)
      .order("created_at", { ascending: options.status === "menunggu" })
      .range(from, from + perPage - 1));
  }

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: isMissingTable(error.message, error.code)
        ? "Fitur Bisnis belum aktif di database. Jalankan supabase/apply_all.sql di SQL Editor."
        : "Transaksi bisnis tidak dapat dimuat.",
    };
  }

  let rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeDeal
  );

  rows = await attachRequesters(rows, supabase);
  rows = await attachItems(rows, supabase);

  const search = (options.search ?? "").trim().toLowerCase();
  const filtered = search
    ? rows.filter((row) => {
        const name = row.requester?.ic_name.toLowerCase() ?? "";
        const username = row.requester?.username.toLowerCase() ?? "";
        const items = (row.items ?? [])
          .map((item) => item.item_name.toLowerCase())
          .join(" ");
        return (
          name.includes(search) ||
          username.includes(search) ||
          row.partner_name.toLowerCase().includes(search) ||
          items.includes(search)
        );
      })
    : rows;

  return {
    items: filtered,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}

export async function countBusinessByStatus(
  status: BusinessStatus
): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("business_deals")
    .select("id", { count: "exact", head: true })
    .eq("status", status);

  return count ?? 0;
}

/** Tiga paketan olahan Barang Haram yang boleh dipertukarkan. */
const BUSINESS_PAKETAN = new Set([
  "paketan jamur",
  "paketan singkong",
  "paketan borax",
]);

/**
 * Barang yang boleh dipakai di menu Bisnis: seluruh kategori Prepare dan
 * Attachment plus tiga paketan olahan Barang Haram. Aturan yang sama
 * ditegakkan RPC `business_item_allowed`, jadi daftar di sini hanya untuk
 * tampilan.
 */
export async function listBusinessItems(): Promise<{
  items: ItemStock[];
  error?: string;
}> {
  const supabase = await createClient();

  const { data: categories, error: categoryError } = await supabase
    .from("categories")
    .select("id, name");

  if (categoryError) {
    return { items: [], error: "Kategori barang tidak dapat dimuat." };
  }

  const rows = (categories ?? []) as { id: string; name: string }[];
  const byKey = new Map(
    rows.map((category) => [category.name.trim().toLowerCase(), category])
  );

  const allowedCategories = [
    byKey.get("prepare"),
    byKey.get("attachment"),
    byKey.get("barang haram"),
  ].filter((category): category is { id: string; name: string } =>
    Boolean(category)
  );

  const categoryIds = allowedCategories.map((category) => category.id);

  if (categoryIds.length === 0) {
    return {
      items: [],
      error: "Kategori Prepare, Attachment, dan Barang Haram belum tersedia.",
    };
  }

  const build = (columns: string) =>
    supabase
      .from("item_stock")
      .select(columns)
      .in("category_id", categoryIds)
      .eq("is_active", true)
      .order("name", { ascending: true });

  let { data, error } = await build(ITEM_COLUMNS);

  // Kolom paket baru ada sejak migrasi 0034.
  if (error?.code === "42703") {
    ({ data, error } = await build(ITEM_COLUMNS.replace(", bundle_kind", "")));
  }

  if (error) {
    return { items: [], error: "Daftar barang tidak dapat dimuat." };
  }

  const categoryNameById = new Map(
    allowedCategories.map((category) => [category.id, category.name])
  );

  const items = ((data ?? []) as unknown as Record<string, unknown>[])
    .filter((row) => {
      // Paket tidak punya stok sendiri; RPC juga menolaknya.
      if (row.is_bundle) return false;

      const categoryName = String(
        categoryNameById.get(String(row.category_id)) ?? ""
      )
        .trim()
        .toLowerCase();
      const name = String(row.name ?? "").trim().toLowerCase();

      if (categoryName === "prepare" || categoryName === "attachment") {
        return true;
      }
      return categoryName === "barang haram" && BUSINESS_PAKETAN.has(name);
    })
    .map((row) => ({
      ...(row as unknown as ItemStock),
      sell_price: toNullableNumber(row.sell_price),
      sell_price_kotor: toNullableNumber(row.sell_price_kotor),
      deposit_price: toNullableNumber(row.deposit_price),
      physical_stock: toNumber(row.physical_stock),
      reserved_stock: toNumber(row.reserved_stock),
      available_stock: toNumber(row.available_stock),
      available_pcs: toNumber(row.available_pcs),
      pack_size: Math.max(1, toNumber(row.pack_size ?? 1)),
      is_bundle: Boolean(row.is_bundle),
      category_name: categoryNameById.get(String(row.category_id)) ?? null,
    }));

  return { items };
}

/**
 * Ringkasan nilai satu arah transaksi, dihitung dari snapshot harga barang
 * ditambah uang pada arah yang sama (bila ada).
 */
export function dealValue(
  deal: Pick<
    BusinessDeal,
    "items" | "money_direction" | "money_amount"
  > | null,
  direction: "keluar" | "masuk"
): number {
  if (!deal) return 0;

  const goods = (deal.items ?? [])
    .filter((item) => item.direction === direction)
    .reduce(
      (total, item) => total + (item.unit_price ?? 0) * item.quantity,
      0
    );

  const money =
    deal.money_direction === direction ? Number(deal.money_amount ?? 0) : 0;

  return goods + money;
}
