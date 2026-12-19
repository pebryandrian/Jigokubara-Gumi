import "server-only";

import { createClient } from "@/lib/supabase/server";
import { getProofUrls } from "@/services/proofs";
import type {
  CraftingIngredient,
  CraftingRecipe,
  CraftingRequest,
  CraftingRequestItem,
  CraftingStatus,
  ItemUnit,
} from "@/types";

export interface CraftingRecipeListResult {
  items: CraftingRecipe[];
  error?: string;
}

export interface CraftingRequestListResult {
  items: CraftingRequest[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

interface ItemLookup {
  id: string;
  name: string;
  unit: ItemUnit;
  image_path: string | null;
  category_id: string | null;
  available_stock: number;
}

const RECIPE_COLUMNS =
  "id, name, description, output_item_id, output_quantity, is_active, sort_order, created_at, updated_at";

const REQUEST_COLUMNS =
  "id, user_id, recipe_id, recipe_name, output_item_id, output_item_name, output_unit, output_quantity, actual_output_quantity, batches, status, note, rejection_reason, proof_path, processed_by, decided_at, created_at, updated_at";

/**
 * Urutan percobaan kolom: lengkap, tanpa proof_path (migrasi 0048),
 * lalu tanpa hasil nyata (migrasi 0037).
 */
const REQUEST_COLUMN_SETS = [
  REQUEST_COLUMNS,
  REQUEST_COLUMNS.replace("proof_path, ", ""),
  REQUEST_COLUMNS.replace("actual_output_quantity, ", "").replace(
    "proof_path, ",
    ""
  ),
];

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function loadItemLookup(
  ids: string[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<Map<string, ItemLookup>> {
  if (ids.length === 0) return new Map();

  const { data } = await supabase
    .from("item_stock")
    .select("id, name, unit, image_path, category_id, available_stock")
    .in("id", ids);

  return new Map(
    ((data ?? []) as Record<string, unknown>[]).map((row) => [
      String(row.id),
      {
        id: String(row.id),
        name: String(row.name),
        unit: row.unit as ItemUnit,
        image_path: (row.image_path as string | null) ?? null,
        category_id: (row.category_id as string | null) ?? null,
        available_stock: toNumber(row.available_stock),
      },
    ])
  );
}

async function loadCategoryNames(
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<Map<string, string>> {
  const { data } = await supabase.from("categories").select("id, name");

  return new Map(
    ((data ?? []) as { id: string; name: string }[]).map((row) => [
      row.id,
      row.name,
    ])
  );
}

export async function listCraftingRecipes(options?: {
  includeInactive?: boolean;
}): Promise<CraftingRecipeListResult> {
  const supabase = await createClient();

  let query = supabase
    .from("crafting_recipes")
    .select(RECIPE_COLUMNS)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (!options?.includeInactive) {
    query = query.eq("is_active", true);
  }

  const { data, error } = await query;

  if (error) {
    return {
      items: [],
      error: "Resep crafting tidak dapat dimuat.",
    };
  }

  const recipes = (data ?? []) as unknown as Record<string, unknown>[];

  if (recipes.length === 0) {
    return { items: [] };
  }

  const recipeIds = recipes.map((row) => String(row.id));

  let ingredientRows: unknown = null;
  let ingredientColumns = "id, recipe_id, item_id, quantity, order_index";

  // order_index baru ada sejak migrasi 0049; sebelum itu urutan alfabetis.
  for (const columns of [
    ingredientColumns,
    "id, recipe_id, item_id, quantity",
  ]) {
    const { data, error } = await supabase
      .from("crafting_recipe_ingredients")
      .select(columns)
      .in("recipe_id", recipeIds);

    if (!error) {
      ingredientRows = data;
      ingredientColumns = columns;
      break;
    }
  }

  const hasOrder = ingredientColumns.includes("order_index");
  const ingredients = (ingredientRows ?? []) as Record<string, unknown>[];
  const itemIds = [
    ...new Set([
      ...recipes.map((row) => String(row.output_item_id)),
      ...ingredients.map((row) => String(row.item_id)),
    ]),
  ];

  const [itemMap, categoryNames] = await Promise.all([
    loadItemLookup(itemIds, supabase),
    loadCategoryNames(supabase),
  ]);

  const grouped = new Map<string, (CraftingIngredient & { _order: number })[]>();

  for (const row of ingredients) {
    const item = itemMap.get(String(row.item_id));
    const list = grouped.get(String(row.recipe_id)) ?? [];

    list.push({
      id: String(row.id),
      recipe_id: String(row.recipe_id),
      item_id: String(row.item_id),
      item_name: item?.name ?? "Barang tidak ditemukan",
      unit: item?.unit ?? "pcs",
      quantity: toNumber(row.quantity),
      image_path: item?.image_path ?? null,
      category_name: item?.category_id
        ? categoryNames.get(item.category_id) ?? null
        : null,
      available_stock: item?.available_stock ?? 0,
      _order: hasOrder ? toNumber(row.order_index) : 0,
    });

    grouped.set(String(row.recipe_id), list);
  }

  return {
    items: recipes.map((row) => {
      const output = itemMap.get(String(row.output_item_id));

      return {
        id: String(row.id),
        name: String(row.name),
        description: (row.description as string | null) ?? null,
        output_item_id: String(row.output_item_id),
        output_quantity: toNumber(row.output_quantity),
        is_active: Boolean(row.is_active),
        sort_order: toNumber(row.sort_order),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
        output_item_name: output?.name ?? "Barang tidak ditemukan",
        output_unit: output?.unit ?? "pcs",
        output_image: output?.image_path ?? null,
        output_available_stock: output?.available_stock ?? 0,
        ingredients: (grouped.get(String(row.id)) ?? [])
          .sort((a, b) =>
            hasOrder
              ? a._order - b._order || a.item_name.localeCompare(b.item_name)
              : a.item_name.localeCompare(b.item_name)
          )
          .map((ingredient) => ({
            id: ingredient.id,
            recipe_id: ingredient.recipe_id,
            item_id: ingredient.item_id,
            item_name: ingredient.item_name,
            unit: ingredient.unit,
            quantity: ingredient.quantity,
            image_path: ingredient.image_path,
            category_name: ingredient.category_name,
            available_stock: ingredient.available_stock,
          })),
      };
    }),
  };
}

async function attachRequestItems(
  rows: CraftingRequest[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<CraftingRequest[]> {
  if (rows.length === 0) return rows;

  const { data } = await supabase
    .from("crafting_request_items")
    .select("id, request_id, item_id, item_name, unit, quantity")
    .in(
      "request_id",
      rows.map((row) => row.id)
    );

  const rawItems = (data ?? []) as Record<string, unknown>[];
  const itemIds = [...new Set(rawItems.map((row) => String(row.item_id)))];

  const { data: catalog } = itemIds.length
    ? await supabase.from("items").select("id, image_path").in("id", itemIds)
    : { data: [] as { id: string; image_path: string | null }[] };

  const imageMap = new Map(
    ((catalog ?? []) as { id: string; image_path: string | null }[]).map(
      (item) => [item.id, item.image_path]
    )
  );

  const grouped = new Map<string, CraftingRequestItem[]>();

  for (const raw of rawItems) {
    const item: CraftingRequestItem = {
      id: String(raw.id),
      request_id: String(raw.request_id),
      item_id: String(raw.item_id),
      item_name: String(raw.item_name),
      unit: raw.unit as ItemUnit,
      quantity: toNumber(raw.quantity),
      item_image: imageMap.get(String(raw.item_id)) ?? null,
    };

    const list = grouped.get(item.request_id) ?? [];
    list.push(item);
    grouped.set(item.request_id, list);
  }

  const outputIds = [...new Set(rows.map((row) => row.output_item_id))];
  const { data: outputs } = outputIds.length
    ? await supabase.from("items").select("id, image_path").in("id", outputIds)
    : { data: [] as { id: string; image_path: string | null }[] };

  const outputImages = new Map(
    ((outputs ?? []) as { id: string; image_path: string | null }[]).map(
      (item) => [item.id, item.image_path]
    )
  );

  return rows.map((row) => ({
    ...row,
    output_image: outputImages.get(row.output_item_id) ?? null,
    items: (grouped.get(row.id) ?? []).sort((a, b) =>
      a.item_name.localeCompare(b.item_name)
    ),
  }));
}

async function attachRequesters(
  rows: CraftingRequest[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<CraftingRequest[]> {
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

function normalizeRequest(row: Record<string, unknown>): CraftingRequest {
  const expected = toNumber(row.output_quantity);

  return {
    ...(row as unknown as CraftingRequest),
    output_quantity: expected,
    // Baris lama tanpa hasil nyata dianggap sesuai perkiraan.
    actual_output_quantity:
      row.actual_output_quantity === null ||
      row.actual_output_quantity === undefined
        ? expected
        : toNumber(row.actual_output_quantity),
    batches: toNumber(row.batches),
  };
}

export async function listMyCraftingRequests(options?: {
  status?: CraftingStatus | "all";
  limit?: number;
}): Promise<{ items: CraftingRequest[]; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { items: [], error: "Sesi tidak valid." };

  const build = (columns: string) => {
    let query = supabase
      .from("crafting_requests")
      .select(columns)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(options?.limit ?? 50);

    if (options?.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query;
  };

  let data: unknown = null;
  let error: { code?: string; message: string } | null = null;

  // Coba kolom lengkap dulu, lalu turun satu per satu bila migrasi
  // 0048/0037 belum dijalankan.
  for (const columns of REQUEST_COLUMN_SETS) {
    const attempt = await build(columns);
    data = attempt.data;
    error = attempt.error;
    if (!error) break;
    if (error.code !== "42703") break;
  }

  if (error) {
    return { items: [], error: "Riwayat crafting tidak dapat dimuat." };
  }

  const rows = await withProofUrls(
    ((data ?? []) as unknown as Record<string, unknown>[]).map(normalizeRequest)
  );

  return { items: await attachRequestItems(rows, supabase) };
}

/** Melampirkan signed URL bukti untuk laporan yang punya proof_path. */
async function withProofUrls(rows: CraftingRequest[]): Promise<CraftingRequest[]> {
  if (!rows.some((row) => row.proof_path)) return rows;

  const urls = await getProofUrls(rows.map((row) => row.proof_path));

  return rows.map((row) => ({
    ...row,
    proof_url: row.proof_path ? urls.get(row.proof_path) ?? null : null,
  }));
}

export async function listCraftingForReview(options: {
  status?: CraftingStatus | "all";
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<CraftingRequestListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 15;
  const from = (page - 1) * perPage;

  function build(columns: string) {
    let query = supabase
      .from("crafting_requests")
      .select(columns, { count: "exact" as const });

    if (options.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query
      .order("created_at", { ascending: options.status === "menunggu" })
      .range(from, from + perPage - 1);
  }

  let data: unknown = null;
  let count: number | null = 0;
  let error: { code?: string; message: string } | null = null;

  // Coba kolom lengkap dulu, lalu turun satu per satu bila migrasi
  // 0048/0037 belum dijalankan.
  for (const columns of REQUEST_COLUMN_SETS) {
    const attempt = await build(columns);
    data = attempt.data;
    count = attempt.count;
    error = attempt.error;
    if (!error) break;
    if (error.code !== "42703") break;
  }

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Permintaan crafting tidak dapat dimuat.",
    };
  }

  let rows = await withProofUrls(
    ((data ?? []) as unknown as Record<string, unknown>[]).map(
      normalizeRequest
    )
  );

  rows = await attachRequesters(rows, supabase);
  rows = await attachRequestItems(rows, supabase);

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
          row.recipe_name.toLowerCase().includes(search) ||
          row.output_item_name.toLowerCase().includes(search) ||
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

export async function countCraftingByStatus(
  status: CraftingStatus
): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("crafting_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", status);

  return count ?? 0;
}
