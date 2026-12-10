import "server-only";

import { createClient } from "@/lib/supabase/server";
import { getProofUrls } from "@/services/proofs";
import type { Order, OrderItem, OrderStatus } from "@/types";

export interface OrderListResult {
  items: Order[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

const ORDER_COLUMNS =
  "id, user_id, status, payment_status, total_bersih, total_kotor, note, proof_path, rejection_reason, processed_by, decided_at, completed_at, created_at, updated_at";

/** Dipakai bila migrasi 0022 belum dijalankan di database. */
const ORDER_COLUMNS_LEGACY = ORDER_COLUMNS.replace("payment_status, ", "");

function isMissingPaymentColumn(error: {
  code?: string;
  message?: string;
} | null): boolean {
  return Boolean(
    error &&
      (error.code === "42703" || /payment_status/i.test(error.message ?? ""))
  );
}

function normalizeOrder(row: Record<string, unknown>): Order {
  return {
    ...(row as unknown as Order),
    payment_status: (row.payment_status as Order["payment_status"]) ?? "lunas",
    total_bersih: toNumber(row.total_bersih),
    total_kotor: toNumber(row.total_kotor),
  };
}

function normalizeItem(row: Record<string, unknown>): OrderItem {
  return {
    ...(row as unknown as OrderItem),
    price_snapshot:
      row.price_snapshot === null || row.price_snapshot === undefined
        ? null
        : Number(row.price_snapshot),
    subtotal:
      row.subtotal === null || row.subtotal === undefined
        ? null
        : Number(row.subtotal),
  };
}

async function attachItems(
  rows: Order[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<Order[]> {
  if (rows.length === 0) return rows;

  const { data } = await supabase
    .from("order_items")
    .select(
      "id, order_id, item_id, item_name, unit, quantity, price_snapshot, currency_snapshot, subtotal"
    )
    .in(
      "order_id",
      rows.map((row) => row.id)
    );

  const rawItems = (data ?? []) as Record<string, unknown>[];
  const itemIds = [...new Set(rawItems.map((row) => String(row.item_id)))];

  // Ikon barang diambil dari katalog: order hanya menyimpan snapshot nama.
  const { data: catalog } = itemIds.length
    ? await supabase
        .from("items")
        .select("id, image_path")
        .in("id", itemIds)
    : { data: [] as { id: string; image_path: string | null }[] };

  const imageMap = new Map(
    ((catalog ?? []) as { id: string; image_path: string | null }[]).map(
      (item) => [item.id, item.image_path]
    )
  );

  const grouped = new Map<string, OrderItem[]>();
  for (const raw of rawItems) {
    const item: OrderItem = {
      ...normalizeItem(raw),
      item_image: imageMap.get(String(raw.item_id)) ?? null,
    };
    const list = grouped.get(item.order_id) ?? [];
    list.push(item);
    grouped.set(item.order_id, list);
  }

  return rows.map((row) => ({ ...row, items: grouped.get(row.id) ?? [] }));
}

async function attachRequesters(
  rows: Order[],
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<Order[]> {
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

async function withProofUrls(rows: Order[]): Promise<Order[]> {
  if (rows.length === 0) return rows;

  const urls = await getProofUrls(rows.map((row) => row.proof_path));

  return rows.map((row) => ({
    ...row,
    proof_url: row.proof_path ? (urls.get(row.proof_path) ?? null) : null,
  }));
}

export async function listMyOrders(options?: {
  status?: OrderStatus | "all";
  limit?: number;
}): Promise<{ items: Order[]; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { items: [], error: "Sesi tidak valid." };

  const buildQuery = (columns: string) => {
    let query = supabase
      .from("orders")
      .select(columns)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(options?.limit ?? 50);

    if (options?.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query;
  };

  let { data, error } = await buildQuery(ORDER_COLUMNS);

  if (isMissingPaymentColumn(error)) {
    ({ data, error } = await buildQuery(ORDER_COLUMNS_LEGACY));
  }

  if (error) {
    return { items: [], error: "Order tidak dapat dimuat." };
  }

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(normalizeOrder);

  return { items: await withProofUrls(await attachItems(rows, supabase)) };
}

export async function listOrdersForReview(options: {
  status?: OrderStatus | "all";
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<OrderListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 15;
  const from = (page - 1) * perPage;

  const buildQuery = (columns: string) => {
    let query = supabase.from("orders").select(columns, { count: "exact" });

    if (options.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    return query
      .order("created_at", { ascending: options.status === "menunggu" })
      .range(from, from + perPage - 1);
  };

  let { data, count, error } = await buildQuery(ORDER_COLUMNS);

  if (isMissingPaymentColumn(error)) {
    ({ data, count, error } = await buildQuery(ORDER_COLUMNS_LEGACY));
  }

  if (error) {
    return {
      items: [],
      total: 0,
      page,
      perPage,
      totalPages: 1,
      error: "Daftar order tidak dapat dimuat.",
    };
  }

  let rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(normalizeOrder);

  rows = await attachRequesters(rows, supabase);
  rows = await withProofUrls(await attachItems(rows, supabase));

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

export async function countOrdersByStatus(
  status: OrderStatus
): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq("status", status);

  return count ?? 0;
}
