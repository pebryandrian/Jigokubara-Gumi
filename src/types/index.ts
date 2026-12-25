export type MemberStatus = "pending" | "active" | "rejected" | "suspended";

export type PermissionCode =
  | "members.approve"
  | "members.manage"
  | "treasury.read"
  | "treasury.write"
  | "inventory.read"
  | "inventory.manage"
  | "catalog.manage"
  | "orders.review"
  | "deposits.review"
  | "deposits.rules"
  | "payroll.pay"
  | "audit.read"
  | "archives.manage"
  | "announcements.manage"
  | "settings.manage";

export interface Rank {
  id: string;
  name: string;
  is_system: boolean;
}

export interface Profile {
  id: string;
  ic_name: string;
  username: string;
  discord_id: string | null;
  status: MemberStatus;
  rank_id: string | null;
  rejection_reason: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  rank?: Pick<Rank, "id" | "name"> | null;
}

export interface CurrentUser {
  user: {
    id: string;
    email: string | null;
  };
  profile: Profile;
  permissions: PermissionCode[];
  isOyabun: boolean;
}

export interface ActivityLog {
  id: string;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
  actor?: {
    ic_name: string;
    username: string;
  } | null;
}

export interface OrganizationSetting {
  key: string;
  value: unknown;
  updated_at: string;
}

// ------------------------------------------------------------
// Fase 2 — Brankas
// ------------------------------------------------------------
export type ItemUnit = "pcs" | "paket" | "clip";
export type CurrencyKind = "bersih" | "kotor";
export type StockStatus = "tersedia" | "menipis" | "habis";
export type StockMovementType =
  | "restock"
  | "order"
  | "setoran"
  | "koreksi"
  | "crafting_withdraw"
  | "crafting_deposit"
  | "business_out"
  | "business_in";

export const ITEM_UNIT_LABELS: Record<ItemUnit, string> = {
  pcs: "Pcs",
  paket: "Paket",
  clip: "Clip",
};

export const CURRENCY_LABELS: Record<CurrencyKind, string> = {
  bersih: "Uang Putih",
  kotor: "Uang Merah",
};

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  tersedia: "Tersedia",
  menipis: "Menipis",
  habis: "Habis",
};

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  restock: "Restock",
  order: "Withdraw",
  setoran: "Setoran",
  koreksi: "Koreksi",
  crafting_withdraw: "Bahan Crafting",
  crafting_deposit: "Hasil Crafting",
  business_out: "Bisnis Keluar",
  business_in: "Bisnis Masuk",
};

export interface Category {
  id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Item {
  id: string;
  category_id: string;
  name: string;
  subcategory: string | null;
  unit: ItemUnit;
  pack_contents: string | null;
  sell_price: number | null;
  sell_price_kotor: number | null;
  deposit_price: number | null;
  currency: CurrencyKind;
  min_stock: number;
  image_path: string | null;
  description: string | null;
  requires_deposit: boolean;
  is_sellable: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  /** Jenis paket: setoran atau paket ambil (withdraw). */
  bundle_kind?: BundleKind | null;
}

/** Paket setoran: stok masuk komponen saat verifikasi. */
export type BundleKind = "deposit" | "withdraw";

export interface BundleContent {
  item_id: string;
  item_name: string;
  quantity: number;
  available_stock?: number;
}

export interface ItemStock extends Item {
  physical_stock: number;
  reserved_stock: number;
  available_stock: number;
  /** Jumlah pcs per satuan transaksi (mis. 1 paket = 100 pcs). */
  pack_size: number;
  physical_pcs: number;
  reserved_pcs: number;
  available_pcs: number;
  stock_status: StockStatus;
  stock_value: number | null;
  /** Barang paket: stoknya dihitung dari komponen, bukan dirinya. */
  is_bundle: boolean;
  /** Untuk paket withdraw: berapa paket yang bisa diambil sekarang. */
  bundle_available?: number;
  /** Isi paket, untuk ditampilkan di antarmuka. */
  bundle_contents?: BundleContent[];
  category_name?: string | null;
}

export interface StockMovement {
  id: string;
  item_id: string;
  movement_type: StockMovementType;
  quantity: number;
  reference_id: string | null;
  actor_id: string | null;
  note: string | null;
  created_at: string;
  item_name?: string | null;
  actor_name?: string | null;
}

// ------------------------------------------------------------
// Fase 3 — Order
// ------------------------------------------------------------
export type OrderStatus =
  | "menunggu"
  | "disetujui"
  | "ditolak"
  | "selesai"
  | "dibatalkan";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  menunggu: "Menunggu",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  selesai: "Selesai",
  dibatalkan: "Dibatalkan",
};

export type OrderPaymentStatus = "lunas" | "hutang";

export const ORDER_PAYMENT_LABELS: Record<OrderPaymentStatus, string> = {
  lunas: "Lunas",
  hutang: "Hutang",
};

export interface OrderItem {
  id: string;
  order_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  quantity: number;
  price_snapshot: number | null;
  currency_snapshot: CurrencyKind;
  subtotal: number | null;
  item_image?: string | null;
  category_name?: string | null;
  /** Terisi bila baris ini mewakili satu paket withdraw. */
  bundle_item_id?: string | null;
  bundle_contents?: BundleContent[];
}

export interface Order {
  id: string;
  user_id: string;
  status: OrderStatus;
  payment_status: OrderPaymentStatus;
  total_bersih: number;
  total_kotor: number;
  paid_bersih: number;
  paid_kotor: number;
  note: string | null;
  proof_path: string | null;
  rejection_reason: string | null;
  processed_by: string | null;
  decided_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  items?: OrderItem[];
  proof_url?: string | null;
  requester?: {
    ic_name: string;
    username: string;
    rank_name: string | null;
  } | null;
  processor_name?: string | null;
}

// ------------------------------------------------------------
// Fase 10 — Crafting
// ------------------------------------------------------------
export type CraftingStatus =
  | "menunggu"
  | "disetujui"
  | "ditolak"
  | "dibatalkan";

export const CRAFTING_STATUS_LABELS: Record<CraftingStatus, string> = {
  menunggu: "Menunggu",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

export interface CraftingIngredient {
  id: string;
  recipe_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  quantity: number;
  image_path: string | null;
  category_name: string | null;
  available_stock: number;
}

export interface CraftingRecipe {
  id: string;
  name: string;
  description: string | null;
  output_item_id: string;
  output_quantity: number;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  output_item_name: string;
  output_unit: ItemUnit;
  output_image: string | null;
  output_available_stock: number;
  ingredients: CraftingIngredient[];
}

export interface CraftingRequestItem {
  id: string;
  request_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  quantity: number;
  item_image?: string | null;
}

export interface CraftingRequest {
  id: string;
  user_id: string;
  recipe_id: string;
  recipe_name: string;
  output_item_id: string;
  output_item_name: string;
  output_unit: ItemUnit;
  /** Perkiraan hasil: hasil resep × jumlah craft. */
  output_quantity: number;
  /** Hasil nyata setelah crafting; 0 bila semua gagal. */
  actual_output_quantity?: number | null;
  batches: number;
  status: CraftingStatus;
  note: string | null;
  rejection_reason: string | null;
  /** Path bukti gambar di bucket privat bukti. */
  proof_path?: string | null;
  /** Signed URL bukti (sementara), diisi di server. */
  proof_url?: string | null;
  processed_by: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  output_image?: string | null;
  items?: CraftingRequestItem[];
  requester?: {
    ic_name: string;
    username: string;
    rank_name: string | null;
  } | null;
}

// ------------------------------------------------------------
// Bisnis antar kelompok (Barang Haram)
// ------------------------------------------------------------
export type BusinessStatus =
  | "menunggu"
  | "disetujui"
  | "ditolak"
  | "dibatalkan";

export const BUSINESS_STATUS_LABELS: Record<BusinessStatus, string> = {
  menunggu: "Menunggu",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
  dibatalkan: "Dibatalkan",
};

export type BusinessDirection = "keluar" | "masuk";

export const BUSINESS_DIRECTION_LABELS: Record<BusinessDirection, string> = {
  keluar: "Keluar",
  masuk: "Masuk",
};

export interface BusinessDealItem {
  id: string;
  deal_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  direction: BusinessDirection;
  quantity: number;
  /** Harga per pcs saat transaksi dibuat (boleh kosong). */
  unit_price: number | null;
  item_image?: string | null;
}

export interface BusinessDeal {
  id: string;
  partner_name: string;
  note: string | null;
  status: BusinessStatus;
  user_id: string;
  processed_by: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  /** keluar = organisasi membayar, masuk = organisasi menerima uang. */
  money_direction?: BusinessDirection | null;
  /** Akun brankas uang yang dipakai. */
  money_currency?: TreasuryAccountCode | null;
  /** Nominal uang; null berarti transaksi murni barter barang. */
  money_amount?: number | null;
  items?: BusinessDealItem[];
  requester?: {
    ic_name: string;
    username: string;
    rank_name: string | null;
  } | null;
}

// ------------------------------------------------------------
// Fase 4 — Treasury
// ------------------------------------------------------------
export type TreasuryAccountCode = "putih" | "merah";

export type TreasuryTransactionType =
  | "masuk"
  | "keluar"
  | "setoran"
  | "penarikan";

export type TreasuryTransactionStatus = "menunggu" | "disetujui" | "ditolak";

export const TREASURY_TYPE_LABELS: Record<TreasuryTransactionType, string> = {
  masuk: "Pemasukan",
  keluar: "Pengeluaran",
  setoran: "Setoran",
  penarikan: "Penarikan",
};

export const TREASURY_STATUS_LABELS: Record<
  TreasuryTransactionStatus,
  string
> = {
  menunggu: "Menunggu",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
};

export const TREASURY_ACCOUNT_LABELS: Record<TreasuryAccountCode, string> = {
  putih: "Uang Putih",
  merah: "Uang Merah",
};

export interface TreasuryAccount {
  id: string;
  code: TreasuryAccountCode;
  name: string;
  description: string | null;
  sort_order: number;
  balance: number;
  total_masuk: number;
  total_keluar: number;
  pending_count: number;
}

export interface TreasuryTransaction {
  id: string;
  account_id: string;
  type: TreasuryTransactionType;
  status: TreasuryTransactionStatus;
  amount: number;
  description: string;
  reference: string | null;
  /** Terisi bila pemasukan dicatat otomatis dari ACC/Tandai lunas withdraw. */
  order_id: string | null;
  created_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  account_code?: TreasuryAccountCode | null;
  account_name?: string | null;
  creator_name?: string | null;
  decider_name?: string | null;
}

// ------------------------------------------------------------
// Fase 5 — Setoran Wajib & Payroll
// ------------------------------------------------------------
export type DepositPeriod = "harian" | "mingguan";
export type DepositStatus = "menunggu" | "diverifikasi" | "ditolak";

export const DEPOSIT_PERIOD_LABELS: Record<DepositPeriod, string> = {
  harian: "Harian",
  mingguan: "Mingguan",
};

export const DEPOSIT_STATUS_LABELS: Record<DepositStatus, string> = {
  menunggu: "Menunggu verifikasi",
  diverifikasi: "Diverifikasi",
  ditolak: "Ditolak",
};

export interface DepositRule {
  id: string;
  item_id: string;
  target_quantity: number;
  period: DepositPeriod;
  is_active: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
  item_name?: string | null;
  unit?: ItemUnit | null;
  deposit_price?: number | null;
  pack_size?: number | null;
}

export interface Deposit {
  id: string;
  user_id: string;
  item_id: string;
  rule_id: string | null;
  quantity: number;
  unit_price: number;
  value: number;
  status: DepositStatus;
  period_start: string;
  period_end: string;
  note: string | null;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  payroll_id: string | null;
  batch_id: string | null;
  proof_path: string | null;
  payment_status: OrderPaymentStatus;
  created_at: string;
  item_name?: string | null;
  item_image?: string | null;
  pack_contents?: string | null;
  proof_url?: string | null;
  unit?: ItemUnit | null;
  requester?: {
    ic_name: string;
    username: string;
    rank_name: string | null;
  } | null;
  verifier_name?: string | null;
}

export interface DepositProgress {
  rule_id: string;
  item_id: string;
  item_name: string;
  unit: ItemUnit;
  target_quantity: number;
  period: DepositPeriod;
  period_start: string;
  period_end: string;
  verified_quantity: number;
  pending_quantity: number;
  deposit_price: number | null;
  /** Jumlah pcs per satuan harga (mis. 100 untuk paket isi 100 pcs). */
  pack_size: number;
  status: "terpenuhi" | "kurang" | "belum" | "terlambat";
}

export interface PayrollDebtOrder {
  order_id: string;
  putih: number;
  kotor: number;
}

export interface Payroll {
  id: string;
  user_id: string;
  total_amount: number;
  deposit_count: number;
  debt_offset_putih: number;
  debt_offset_kotor: number;
  debt_orders?: PayrollDebtOrder[] | null;
  paid_by: string | null;
  note: string | null;
  created_at: string;
  member_name?: string | null;
  member_username?: string | null;
  payer_name?: string | null;
  deposits?: Deposit[];
}

export interface EarningsRow {
  user_id: string;
  ic_name: string;
  username: string;
  unpaid_amount: number;
  unpaid_putih: number;
  unpaid_kotor: number;
  unpaid_count: number;
  paid_amount: number;
  pending_count: number;
  debt_putih: number;
  debt_kotor: number;
  debt_count: number;
}

// ------------------------------------------------------------
// Fase 7 — Arsip & Pengumuman
// ------------------------------------------------------------
export interface Announcement {
  id: string;
  title: string;
  body: string;
  is_pinned: boolean;
  /** Tampil sebagai popup saat anggota membuka aplikasi. */
  is_popup: boolean;
  published_at: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  author_name?: string | null;
}

export type ArchiveCategory = "Dokumen" | "Peraturan" | "Keuangan" | "Lainnya";

export const ARCHIVE_CATEGORIES: ArchiveCategory[] = [
  "Dokumen",
  "Peraturan",
  "Keuangan",
  "Lainnya",
];

export interface ArchiveDocument {
  id: string;
  title: string;
  category: ArchiveCategory;
  description: string | null;
  file_path: string;
  file_name: string;
  file_size: number;
  mime_type: string | null;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  uploader_name?: string | null;
  /** Signed URL sementara; null bila bucket belum tersedia. */
  file_url?: string | null;
}