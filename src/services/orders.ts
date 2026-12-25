import "server-only";

import { createClient } from "@/lib/supabase/server";
import { orderDebtValue, splitDebtTotals } from "@/lib/debt";
import { getProofUrls } from "@/services/proofs";
import type { Order, OrderItem, OrderPaymentStatus, OrderStatus } from "@/types";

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
  "id, user_id, status, payment_status, total_bersih, total_kotor, paid_bersih, paid_kotor, note, proof_path, rejection_reason, processed_by, decided_at, completed_at, created_at, updated_at";

/** Dipakai bila migrasi 0055 (pembayaran sebagian order) belum dijalankan. */
const ORDER_COLUMNS_NO_PAID = ORDER_COLUMNS.replace(
  "paid_bersih, paid_kotor, ",
  ""
);

/** Dipakai bila migrasi 0022 belum dijalankan di database. */
const ORDER_COLUMNS_LEGACY = ORDER_COLUMNS_NO_PAID.replace(
  "payment_status, ",
  ""
);

function isMissingPaymentColumn(error: {
  code?: string;
  message?: string;
} | null): boolean {
  return Boolean(
    error &&
      /payment_status/i.test(error.message ?? "") &&
      (error.code === "42703" ||
        /does not exist|could not find/i.test(error.message ?? ""))
  );
}

interface OrderQueryResponse {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

/**
 * Ambil order dengan rantai fallback kolom: versi lengkap -> tanpa kolom
 * pembayaran sebagian -> tanpa payment_status (database lama).
 */
async function fetchOrdersWithFallback(
  run: (columns: string) => PromiseLike<OrderQueryResponse>
): Promise<OrderQueryResponse> {
  let result = await run(ORDER_COLUMNS);

  if (result.error) {
    const message = result.error.message ?? "";

    if (/paid_bersih|paid_kotor/i.test(message)) {
      result = await run(ORDER_COLUMNS_NO_PAID);
    } else if (/payment_status/i.test(message)) {
      return run(ORDER_COLUMNS_LEGACY);
    } else {
      return result;
    }
  }

  if (result.error && /payment_status/i.test(result.error.message ?? "")) {
    return run(ORDER_COLUMNS_LEGACY);
  }

  return result;
}

function normalizeOrder(row: Record<string, unknown>): Order {
  return {
    ...(row as unknown as Order),
    payment_status: (row.payment_status as Order["payment_status"]) ?? "lunas",
    total_bersih: toNumber(row.total_bersih),
    total_kotor: toNumber(row.total_kotor),
    paid_bersih: toNumber(row.paid_bersih),
    paid_kotor: toNumber(row.paid_kotor),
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

  const ITEM_COLUMNS =
    "id, order_id, item_id, item_name, unit, quantity, price_snapshot, currency_snapshot, subtotal, bundle_item_id";
  /** Dipakai bila migrasi 0034 (withdraw bundle) belum dijalankan. */
  const ITEM_COLUMNS_LEGACY = ITEM_COLUMNS.replace(", bundle_item_id", "");

  const fetchItems = (columns: string) =>
    supabase
      .from("order_items")
      .select(columns)
      .in(
        "order_id",
        rows.map((row) => row.id)
      );

  const first = await fetchItems(ITEM_COLUMNS);
  let data = first.data;

  // Kolom `bundle_item_id` baru ada sejak migrasi 0034. Tanpa fallback,
  // seluruh daftar barang gagal dimuat dan kartu tampil kosong.
  if (first.error?.code === "42703") {
    data = (await fetchItems(ITEM_COLUMNS_LEGACY)).data;
  }

  // `data` bisa berbentuk galat bertipe saat fallback dipakai, jadi
  // dilewatkan lewat `unknown` sebelum dibaca sebagai baris.
  const rawItems = (data ?? []) as unknown as Record<string, unknown>[];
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

  // Isi paket withdraw, agar peninjau tahu apa saja yang diserahkan.
  const bundleIds = [
    ...new Set(
      rawItems
        .map((row) => row.bundle_item_id)
        .filter((id): id is string => typeof id === "string")
    ),
  ];
  const { data: bundleRows } = bundleIds.length
    ? await supabase
        .from("item_bundle_contents")
        .select("bundle_item_id, component_item_id, quantity")
        .in("bundle_item_id", bundleIds)
    : { data: [] as { bundle_item_id: string; component_item_id: string; quantity: number }[] };

  const componentIds = [
    ...new Set(((bundleRows ?? []) as { component_item_id: string }[]).map((row) => row.component_item_id)),
  ];
  const { data: componentItems } = componentIds.length
    ? await supabase.from("items").select("id, name").in("id", componentIds)
    : { data: [] as { id: string; name: string }[] };

  const componentNames = new Map(
    ((componentItems ?? []) as { id: string; name: string }[]).map((item) => [
      item.id,
      item.name,
    ])
  );

  const bundleContents = new Map<string, { item_id: string; item_name: string; quantity: number }[]>();
  for (const row of (bundleRows ?? []) as {
    bundle_item_id: string;
    component_item_id: string;
    quantity: number;
  }[]) {
    const list = bundleContents.get(row.bundle_item_id) ?? [];
    list.push({
      item_id: row.component_item_id,
      item_name: componentNames.get(row.component_item_id) ?? "Barang",
      quantity: Number(row.quantity),
    });
    bundleContents.set(row.bundle_item_id, list);
  }

  const grouped = new Map<string, OrderItem[]>();
  for (const raw of rawItems) {
    const bundleId = typeof raw.bundle_item_id === "string" ? raw.bundle_item_id : null;
    const item: OrderItem = {
      ...normalizeItem(raw),
      item_image: imageMap.get(String(raw.item_id)) ?? null,
      bundle_item_id: bundleId,
      bundle_contents: bundleId ? (bundleContents.get(bundleId) ?? []) : undefined,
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

  const { data, error } = await fetchOrdersWithFallback((columns) =>
    buildQuery(columns)
  );

  if (error) {
    return { items: [], error: "Order tidak dapat dimuat." };
  }

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(normalizeOrder);

  return { items: await withProofUrls(await attachItems(rows, supabase)) };
}

export interface MyWithdrawDebt {
  /** Total nilai withdraw hutang yang sudah disetujui/selesai. */
  amount: number;
  /** Banyak order yang membentuk hutang tersebut. */
  count: number;
  /** Order hutang yang masih menunggu keputusan (belum menjadi hutang). */
  pendingCount: number;
  /** Order hutang yang sudah disetujui atau selesai. */
  items: Order[];
  /** Order hutang yang masih menunggu persetujuan. */
  pending: Order[];
  error?: string;
}

/**
 * Hutang withdraw milik anggota yang sedang masuk.
 *
 * Hutang baru dianggap ada setelah order disetujui (barang diserahkan);
 * order berstatus menunggu hanya dihitung sebagai `pendingCount` agar
 * anggota tidak melihat angka hutang yang belum tentu terjadi.
 */
export async function getMyWithdrawDebt(): Promise<MyWithdrawDebt> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      amount: 0,
      count: 0,
      pendingCount: 0,
      items: [],
      pending: [],
      error: "Sesi tidak valid.",
    };
  }

  const { data, error } = await fetchOrdersWithFallback((columns) =>
    supabase
      .from("orders")
      .select(columns)
      .eq("user_id", user.id)
      .eq("payment_status", "hutang")
      .in("status", ["menunggu", "disetujui", "selesai"])
      .order("created_at", { ascending: false })
      .limit(200)
  );

  // Sebelum migrasi 0022, kolom `payment_status` belum ada dan konsep
  // hutang withdraw belum berlaku: tampilkan nol, bukan galat.
  if (isMissingPaymentColumn(error)) {
    return {
      amount: 0,
      count: 0,
      pendingCount: 0,
      items: [],
      pending: [],
    };
  }

  if (error) {
    return {
      amount: 0,
      count: 0,
      pendingCount: 0,
      items: [],
      pending: [],
      error: "Hutang withdraw tidak dapat dimuat.",
    };
  }

  const rows = ((data ?? []) as unknown as Record<string, unknown>[]).map(
    normalizeOrder
  );
  const withItems = await attachItems(rows, supabase);

  const debt = withItems.filter(
    (order) => order.status === "disetujui" || order.status === "selesai"
  );
  const pending = withItems.filter((order) => order.status === "menunggu");

  return {
    amount: debt.reduce((sum, order) => sum + withdrawDebtValue(order), 0),
    count: debt.length,
    pendingCount: pending.length,
    items: debt,
    pending,
  };
}

export async function listOrdersForReview(options: {
  status?: OrderStatus | "all";
  /** Saring status pembayaran; `hutang` dipakai opsi "Hutang". */
  payment?: OrderPaymentStatus | "all";
  /** Batasi ke order yang sudah disetujui/selesai (hutang sudah terjadi). */
  debtOnly?: boolean;
  search?: string;
  page?: number;
  perPage?: number;
}): Promise<OrderListResult> {
  const supabase = await createClient();
  const page = Math.max(1, options.page ?? 1);
  const perPage = options.perPage ?? 15;
  const from = (page - 1) * perPage;

  const buildQuery = (columns: string, withPayment: boolean) => {
    let query = supabase.from("orders").select(columns, { count: "exact" });

    if (options.status && options.status !== "all") {
      query = query.eq("status", options.status);
    }

    // Hutang baru dianggap ada setelah withdraw disetujui.
    if (options.debtOnly) {
      query = query.in("status", ["disetujui", "selesai"]);
    }

    if (withPayment && options.payment && options.payment !== "all") {
      query = query.eq("payment_status", options.payment);
    }

    return query
      .order("created_at", {
        ascending: options.status === "menunggu" || Boolean(options.debtOnly),
      })
      .range(from, from + perPage - 1);
  };

  const fetchReviewOrders = async () => {
    let result = await buildQuery(ORDER_COLUMNS, true);

    if (
      result.error &&
      /paid_bersih|paid_kotor/i.test(result.error.message ?? "")
    ) {
      result = await buildQuery(ORDER_COLUMNS_NO_PAID, true);
    }

    // Kolom `payment_status` belum ada sebelum migrasi 0022: ulangi tanpa
    // filter pembayaran agar daftar tetap tampil.
    if (result.error && /payment_status/i.test(result.error.message ?? "")) {
      result = await buildQuery(ORDER_COLUMNS_LEGACY, false);
    }

    return result;
  };

  const { data, count, error } = await fetchReviewOrders();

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

export interface PreorderLine {
  item_name: string;
  quantity: number;
  unit: string;
}

export interface PreorderRow {
  order_id: string;
  user_id: string;
  ic_name: string;
  username: string;
  status: OrderStatus;
  payment_status: OrderPaymentStatus;
  total_bersih: number;
  total_kotor: number;
  note: string | null;
  created_at: string;
  decided_at: string | null;
  rejection_reason: string | null;
  items: PreorderLine[];
  total_quantity: number;
}

export interface PreorderQueueResult {
  items: PreorderRow[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  /** Ringkasan seluruh PO, tidak terpengaruh paginasi. */
  summary: {
    pending: number;
    approved: number;
    rejected: number;
    quantity: number;
  };
  error?: string;
}

/**
 * Daftar PO (preorder senjata) untuk semua anggota aktif.
 *
 * Membaca view `preorder_overview` yang hanya memuat kolom aman: pemesan,
 * status, catatan, dan isi pesanan. Order biasa tidak ikut terbuka.
 */
export async function listPreorderQueue(options?: {
  status?: OrderStatus | "all";
  page?: number;
  perPage?: number;
}): Promise<PreorderQueueResult> {
  const supabase = await createClient();
  const page = Math.max(1, options?.page ?? 1);
  const perPage = options?.perPage ?? 20;
  const from = (page - 1) * perPage;

  const empty = {
    items: [] as PreorderRow[],
    total: 0,
    page,
    perPage,
    totalPages: 1,
    summary: { pending: 0, approved: 0, rejected: 0, quantity: 0 },
  };

  let query = supabase
    .from("preorder_overview")
    .select(
      "order_id, user_id, ic_name, username, status, payment_status, total_bersih, total_kotor, note, created_at, decided_at, rejection_reason, items, total_quantity",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, from + perPage - 1);

  if (options?.status && options.status !== "all") {
    query = query.eq("status", options.status);
  }

  const { data, count, error } = await query;

  // View belum ada sebelum migrasi 0043.
  if (error) {
    return {
      ...empty,
      error:
        error.code === "42P01" || error.code === "42703"
          ? "Daftar PO belum tersedia di database. Jalankan supabase/apply_all.sql."
          : "Daftar PO tidak dapat dimuat.",
    };
  }

  const rows = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as PreorderRow),
    total_bersih: toNumber(row.total_bersih),
    total_kotor: toNumber(row.total_kotor),
    total_quantity: Number(row.total_quantity ?? 0),
    items: Array.isArray(row.items) ? (row.items as PreorderLine[]) : [],
  }));

  // Ringkasan dihitung dari seluruh PO (bukan hanya halaman ini).
  const { data: allRows } = await supabase
    .from("preorder_overview")
    .select("status, total_quantity");

  const summary = { pending: 0, approved: 0, rejected: 0, quantity: 0 };
  for (const row of (allRows ?? []) as {
    status: OrderStatus;
    total_quantity: number;
  }[]) {
    if (row.status === "menunggu") summary.pending += 1;
    else if (row.status === "disetujui" || row.status === "selesai") {
      summary.approved += 1;
    } else if (row.status === "ditolak" || row.status === "dibatalkan") {
      summary.rejected += 1;
    }
    if (row.status !== "ditolak" && row.status !== "dibatalkan") {
      summary.quantity += Number(row.total_quantity ?? 0);
    }
  }

  return {
    items: rows,
    total: count ?? 0,
    page,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
    summary,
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

export interface WithdrawDebtSummary {
  items: Order[];
  /** Total hutang gabungan: Uang Putih + Uang Merah. */
  totalAmount: number;
  /** Bagian Uang Putih saja. */
  totalBersih: number;
  /** Bagian Uang Merah saja. */
  totalKotor: number;
  count: number;
  /** Order hutang yang masih menunggu keputusan (belum menjadi hutang). */
  pending: Order[];
  pendingCount: number;
  /** Nilai order yang masih menunggu keputusan. */
  pendingAmount: number;
  error?: string;
}

/** Nilai hutang satu order: Uang Putih ditambah Uang Merah. */
export function withdrawDebtValue(order: Order): number {
  return orderDebtValue(order);
}

/**
 * Seluruh hutang withdraw yang sudah terjadi (order disetujui/selesai),
 * plus yang masih menunggu keputusan. Dipakai Ringkasan Keuangan agar
 * Waka/Oyabun melihat satu daftar utang anggota beserta tombol pelunasan.
 */
export async function listWithdrawDebts(
  limit = 200
): Promise<WithdrawDebtSummary> {
  const [result, pending] = await Promise.all([
    listOrdersForReview({
      status: "all",
      payment: "hutang",
      debtOnly: true,
      page: 1,
      perPage: limit,
    }),
    listOrdersForReview({
      status: "menunggu",
      payment: "hutang",
      page: 1,
      perPage: limit,
    }),
  ]);

  if (result.error) {
    return {
      items: [],
      totalAmount: 0,
      totalBersih: 0,
      totalKotor: 0,
      count: 0,
      pending: [],
      pendingCount: 0,
      pendingAmount: 0,
      error: result.error,
    };
  }

  const totals = splitDebtTotals(result.items);
  const pendingTotals = splitDebtTotals(pending.error ? [] : pending.items);

  return {
    items: result.items,
    totalAmount: totals.total,
    totalBersih: totals.bersih,
    totalKotor: totals.kotor,
    count: result.items.length,
    pending: pending.error ? [] : pending.items,
    pendingCount: pending.error ? 0 : pending.total,
    pendingAmount: pendingTotals.total,
  };
}
