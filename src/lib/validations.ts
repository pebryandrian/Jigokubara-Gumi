import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi.")
    .email("Format email tidak valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Kode verifikasi harus 6 angka.");

export const verifyMfaSchema = z.object({
  code: totpCodeSchema,
  next: z.string().max(500).nullable().optional(),
});

export const confirmMfaEnrollmentSchema = z.object({
  factor_id: z.string().trim().min(1, "Faktor 2FA tidak valid.").max(128),
  code: totpCodeSchema,
});

export const disableMfaSchema = z.object({
  code: totpCodeSchema,
});

export const registerSchema = z
  .object({
    ic_name: z
      .string()
      .trim()
      .min(3, "Nama IC minimal 3 karakter.")
      .max(60, "Nama IC maksimal 60 karakter."),
    username: z
      .string()
      .trim()
      .min(3, "Username minimal 3 karakter.")
      .max(24, "Username maksimal 24 karakter.")
      .regex(
        /^[a-zA-Z0-9._]+$/,
        "Username hanya boleh berisi huruf, angka, titik, dan garis bawah."
      ),
    email: z
      .string()
      .trim()
      .min(1, "Email wajib diisi.")
      .email("Format email tidak valid."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(72, "Kata sandi maksimal 72 karakter."),
    confirm_password: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ["confirm_password"],
    message: "Konfirmasi kata sandi tidak cocok.",
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;

/** Ganti kata sandi saat sudah masuk: perlu kata sandi saat ini. */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, "Kata sandi saat ini wajib diisi."),
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(72, "Kata sandi maksimal 72 karakter."),
    confirm_password: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ["confirm_password"],
    message: "Konfirmasi kata sandi tidak cocok.",
  });

/**
 * Permintaan tautan atur ulang kata sandi. Hanya alamat email yang
 * dikirim; server selalu menjawab dengan pesan umum agar tidak
 * membocorkan email mana yang terdaftar.
 */
export const passwordResetRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi.")
    .email("Format email tidak valid."),
});

/** Kata sandi baru setelah pengguna membuka tautan pemulihan. */
export const newPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .max(72, "Kata sandi maksimal 72 karakter."),
    confirm_password: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ["confirm_password"],
    message: "Konfirmasi kata sandi tidak cocok.",
  });

export type PasswordResetRequestInput = z.infer<
  typeof passwordResetRequestSchema
>;
export type NewPasswordInput = z.infer<typeof newPasswordSchema>;

export const approveMemberSchema = z.object({
  user_id: z.string().uuid("ID anggota tidak valid."),
  rank_id: z.string().uuid("Jabatan tidak valid."),
});

export const rejectMemberSchema = z.object({
  user_id: z.string().uuid("ID anggota tidak valid."),
  reason: z
    .string()
    .trim()
    .min(5, "Alasan penolakan minimal 5 karakter.")
    .max(500, "Alasan penolakan maksimal 500 karakter."),
});

export const changeRankSchema = z.object({
  user_id: z.string().uuid("ID anggota tidak valid."),
  rank_id: z.string().uuid("Jabatan tidak valid."),
});

export const setStatusSchema = z.object({
  user_id: z.string().uuid("ID anggota tidak valid."),
  status: z.enum(["pending", "active", "rejected", "suspended"]),
  reason: z.string().trim().max(500).optional(),
});

export const resetLinkSchema = z.object({
  user_id: z.string().uuid("ID anggota tidak valid."),
});

// ------------------------------------------------------------
// Fase 2 — Brankas
// ------------------------------------------------------------
const optionalPrice = z
  .union([z.number(), z.string(), z.null()])
  .transform((value) => {
    if (value === null || value === undefined || value === "") return null;
    const parsed = typeof value === "number" ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  })
  .refine((value) => value === null || (value >= 0 && value <= 1_000_000_000), {
    message: "Harga harus berupa angka 0 atau lebih.",
  });

export const categorySchema = z.object({
  id: z.string().uuid().nullish(),
  name: z
    .string()
    .trim()
    .min(2, "Nama kategori minimal 2 karakter.")
    .max(60, "Nama kategori maksimal 60 karakter."),
  description: z.string().trim().max(500).optional(),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
  is_active: z.boolean().default(true),
});

export const itemSchema = z.object({
  id: z.string().uuid().nullish(),
  category_id: z.string().uuid("Kategori wajib dipilih."),
  name: z
    .string()
    .trim()
    .min(2, "Nama barang minimal 2 karakter.")
    .max(80, "Nama barang maksimal 80 karakter."),
  subcategory: z.string().trim().max(60).optional(),
  unit: z.enum(["pcs", "paket", "clip"]),
  pack_contents: z.string().trim().max(120).optional(),
  sell_price: optionalPrice,
  sell_price_kotor: optionalPrice,
  deposit_price: optionalPrice,
  currency: z.enum(["bersih", "kotor"]),
  min_stock: z.coerce.number().int().min(0).max(1_000_000).default(0),
  description: z.string().trim().max(500).optional(),
  requires_deposit: z.boolean().default(false),
  is_sellable: z.boolean().default(true),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
});

export const stockMovementSchema = z
  .object({
    item_id: z.string().uuid("Barang tidak valid."),
    movement_type: z.enum(["restock", "koreksi"]),
    quantity: z.coerce
      .number()
      .int("Jumlah harus bilangan bulat.")
      .refine((value) => value !== 0, "Jumlah tidak boleh nol."),
    note: z.string().trim().max(300).optional(),
  })
  .refine(
    (data) => data.movement_type !== "koreksi" || (data.note ?? "").length >= 5,
    {
      path: ["note"],
      message: "Koreksi stok wajib menyertakan alasan minimal 5 karakter.",
    }
  );

export type CategoryInput = z.infer<typeof categorySchema>;
export type ItemInput = z.infer<typeof itemSchema>;
export type StockMovementInput = z.infer<typeof stockMovementSchema>;

// ------------------------------------------------------------
// Fase 3 — Order
// ------------------------------------------------------------
export const orderLineSchema = z.object({
  item_id: z.string().uuid("Barang tidak valid."),
  quantity: z.coerce
    .number()
    .int("Jumlah harus bilangan bulat.")
    .min(1, "Jumlah minimal 1.")
    .max(9999, "Jumlah terlalu besar."),
  currency: z.enum(["bersih", "kotor"]).optional(),
  /** Baris preorder: boleh melebihi stok, tidak mencadangkan stok. */
  preorder: z.boolean().optional(),
});

export const createOrderSchema = z.object({
  items: z
    .array(orderLineSchema)
    .min(1, "Pilih minimal satu barang untuk di-withdraw.")
    .max(20, "Satu withdraw maksimal 20 jenis barang."),
  note: z
    .string()
    .trim()
    .min(5, "Catatan wajib diisi minimal 5 karakter.")
    .max(300, "Catatan maksimal 300 karakter."),
  proof_path: z.string().trim().max(300).optional(),
  payment_status: z.enum(["lunas", "hutang"]).default("lunas"),
});

export const decideOrderSchema = z.object({
  order_id: z.string().uuid("Order tidak valid."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const orderIdSchema = z.object({
  order_id: z.string().uuid("Order tidak valid."),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type DecideOrderInput = z.infer<typeof decideOrderSchema>;

// ------------------------------------------------------------
// Fase 4 — Treasury
// ------------------------------------------------------------
const treasuryAmount = z.coerce
  .number()
  .positive("Nominal harus lebih dari nol.")
  .max(99_999_999_999, "Nominal melebihi batas wajar.");

export const treasuryTransactionSchema = z.object({
  account_id: z.string().uuid("Akun saldo tidak valid."),
  type: z.enum(["masuk", "keluar", "setoran"]),
  amount: treasuryAmount,
  description: z
    .string()
    .trim()
    .min(3, "Keterangan wajib diisi minimal 3 karakter.")
    .max(300, "Keterangan maksimal 300 karakter."),
  reference: z.string().trim().max(120).optional(),
});

export const withdrawalSchema = z.object({
  account_id: z.string().uuid("Akun saldo tidak valid."),
  amount: treasuryAmount,
  description: z
    .string()
    .trim()
    .min(3, "Keperluan penarikan wajib diisi minimal 3 karakter.")
    .max(300, "Keperluan maksimal 300 karakter."),
});

export const decideWithdrawalSchema = z.object({
  transaction_id: z.string().uuid("Pengajuan tidak valid."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const transactionIdSchema = z.object({
  transaction_id: z.string().uuid("Transaksi tidak valid."),
});

export type TreasuryTransactionInput = z.infer<typeof treasuryTransactionSchema>;
export type WithdrawalInput = z.infer<typeof withdrawalSchema>;

// ------------------------------------------------------------
// Fase 5 — Setoran Wajib & Payroll
// ------------------------------------------------------------
export const depositRuleSchema = z.object({
  item_id: z.string().uuid("Barang tidak valid."),
  target_quantity: z.coerce
    .number()
    .int("Target harus bilangan bulat.")
    .min(1, "Target minimal 1.")
    .max(9999, "Target terlalu besar."),
  period: z.enum(["harian", "mingguan"]),
  is_active: z.boolean().default(true),
  note: z.string().trim().max(300).optional(),
});

export const submitDepositSchema = z.object({
  item_id: z.string().uuid("Barang tidak valid."),
  quantity: z.coerce
    .number()
    .int("Jumlah harus bilangan bulat.")
    .min(1, "Jumlah minimal 1.")
    .max(9999, "Jumlah terlalu besar."),
  note: z.string().trim().max(300).optional(),
  proof_path: z.string().trim().max(300).optional(),
  payment_status: z.enum(["lunas", "hutang"]).default("hutang"),
});

export const submitDepositsSchema = z.object({
  items: z
    .array(orderLineSchema)
    .min(1, "Pilih minimal satu barang untuk di-deposit.")
    .max(20, "Satu deposit maksimal 20 jenis barang."),
  note: z
    .string()
    .trim()
    .min(5, "Catatan wajib diisi minimal 5 karakter.")
    .max(300, "Catatan maksimal 300 karakter."),
  proof_path: z.string().trim().max(300).optional(),
  payment_status: z.enum(["lunas", "hutang"]).default("hutang"),
});

export const settleDepositsSchema = z.object({
  deposit_ids: z
    .array(z.string().uuid("Setoran tidak valid."))
    .min(1, "Pilih minimal satu setoran.")
    .max(20, "Maksimal 20 setoran sekali proses."),
});

export const verifyDepositSchema = z.object({
  deposit_id: z.string().uuid("Setoran tidak valid."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const verifyDepositsSchema = z.object({
  deposit_ids: z
    .array(z.string().uuid("Setoran tidak valid."))
    .min(1, "Pilih minimal satu setoran.")
    .max(20, "Maksimal 20 setoran sekali proses."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const depositIdSchema = z.object({
  deposit_id: z.string().uuid("Setoran tidak valid."),
});

export const ruleIdSchema = z.object({
  rule_id: z.string().uuid("Aturan tidak valid."),
});

export const payPayrollSchema = z.object({
  user_id: z.string().uuid("Anggota tidak valid."),
  note: z.string().trim().max(300).optional(),
  offset_debt: z.boolean().optional().default(true),
});

export type DepositRuleInput = z.infer<typeof depositRuleSchema>;
export type SubmitDepositInput = z.infer<typeof submitDepositSchema>;
export type SubmitDepositsInput = z.infer<typeof submitDepositsSchema>;

// ------------------------------------------------------------
// Fase 7 - Arsip & Pengumuman
// ------------------------------------------------------------
export const announcementSchema = z.object({
  id: z.string().uuid("Pengumuman tidak valid.").optional(),
  title: z
    .string()
    .trim()
    .min(3, "Judul minimal 3 karakter.")
    .max(120, "Judul maksimal 120 karakter."),
  body: z
    .string()
    .trim()
    .min(5, "Isi pengumuman minimal 5 karakter.")
    .max(4000, "Isi pengumuman maksimal 4000 karakter."),
  is_pinned: z.boolean().default(false),
  is_popup: z.boolean().default(false),
});

export const announcementIdSchema = z.object({
  id: z.string().uuid("Pengumuman tidak valid."),
});

export const archiveDocumentSchema = z.object({
  id: z.string().uuid("Dokumen tidak valid.").optional(),
  title: z
    .string()
    .trim()
    .min(3, "Judul minimal 3 karakter.")
    .max(120, "Judul maksimal 120 karakter."),
  category: z.enum(["Dokumen", "Peraturan", "Keuangan", "Lainnya"], {
    message: "Kategori arsip tidak dikenal.",
  }),
  description: z.string().trim().max(500).optional(),
  file_path: z.string().trim().max(300).optional(),
  file_name: z.string().trim().max(200).optional(),
  file_size: z
    .number()
    .int()
    .min(0)
    .max(20 * 1024 * 1024, "Ukuran berkas maksimal 20 MB.")
    .default(0),
  mime_type: z.string().trim().max(120).optional(),
});

export const archiveDocumentIdSchema = z.object({
  id: z.string().uuid("Dokumen tidak valid."),
});

// ------------------------------------------------------------
// Fase 8 - Master Data & Pengaturan
// ------------------------------------------------------------
export const organizationSettingsSchema = z.object({
  org_name: z
    .string()
    .trim()
    .min(2, "Nama organisasi minimal 2 karakter.")
    .max(60, "Nama organisasi maksimal 60 karakter."),
  org_tagline: z
    .string()
    .trim()
    .max(80, "Tagline maksimal 80 karakter."),
  org_logo_url: z
    .string()
    .trim()
    .max(300, "URL logo maksimal 300 karakter.")
    .refine(
      (value) => value === "" || /^(\/|https?:\/\/)/.test(value),
      "URL logo harus diawali \"/\" atau \"http(s)://\"."
    ),
  contact_discord: z
    .string()
    .trim()
    .max(120, "Kontak Discord maksimal 120 karakter."),
});

export type OrganizationSettingsInput = z.infer<
  typeof organizationSettingsSchema
>;

export type AnnouncementInput = z.infer<typeof announcementSchema>;
export type ArchiveDocumentInput = z.infer<typeof archiveDocumentSchema>;

// ------------------------------------------------------------
// Fase 10 - Crafting
// ------------------------------------------------------------
export const craftingIngredientSchema = z.object({
  item_id: z.string().uuid("Bahan tidak valid."),
  quantity: z.coerce
    .number()
    .int("Jumlah bahan harus bilangan bulat.")
    .min(1, "Jumlah bahan minimal 1.")
    .max(999999, "Jumlah bahan terlalu besar."),
});

export const saveCraftingRecipeSchema = z.object({
  id: z.string().uuid().nullish(),
  name: z
    .string()
    .trim()
    .min(2, "Nama resep minimal 2 karakter.")
    .max(100, "Nama resep maksimal 100 karakter."),
  description: z.string().trim().max(500).optional(),
  output_item_id: z.string().uuid("Barang hasil wajib dipilih."),
  output_quantity: z.coerce
    .number()
    .int("Hasil harus bilangan bulat.")
    .min(1, "Hasil minimal 1.")
    .max(999999, "Hasil terlalu besar."),
  ingredients: z
    .array(craftingIngredientSchema)
    .min(1, "Resep harus memiliki minimal satu bahan.")
    .max(30, "Satu resep maksimal 30 jenis bahan."),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
});

export const submitCraftingSchema = z.object({
  recipe_id: z.string().uuid("Resep tidak valid."),
  batches: z.coerce
    .number()
    .int("Jumlah craft harus bilangan bulat.")
    .min(1, "Jumlah craft minimal 1.")
    .max(999, "Jumlah craft terlalu besar."),
  /**
   * Hasil nyata setelah crafting di dalam game. Boleh 0 bila semua
   * percobaan gagal; karena itu tidak boleh diisi otomatis dari resep.
   */
  actual_output: z
    .number({ error: "Hasil jadi wajib diisi." })
    .int("Hasil jadi harus bilangan bulat.")
    .min(0, "Hasil jadi tidak boleh negatif.")
    .max(999999, "Hasil jadi terlalu besar."),
  note: z.string().trim().max(300, "Catatan maksimal 300 karakter.").optional(),
  proof_path: z.string().trim().max(300).optional(),
});

export const decideCraftingSchema = z.object({
  request_id: z.string().uuid("Permintaan crafting tidak valid."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const craftingRequestIdSchema = z.object({
  request_id: z.string().uuid("Permintaan crafting tidak valid."),
});

// ------------------------------------------------------------
// Bisnis antar kelompok (Barang Haram)
// ------------------------------------------------------------
export const businessLineSchema = z.object({
  item_id: z.string().uuid("Barang tidak valid."),
  quantity: z.coerce
    .number()
    .int("Jumlah harus bilangan bulat.")
    .min(1, "Jumlah minimal 1.")
    .max(999999, "Jumlah terlalu besar."),
});

export const submitBusinessDealSchema = z
  .object({
    partner_name: z
      .string()
      .trim()
      .min(2, "Nama kelompok mitra minimal 2 karakter.")
      .max(80, "Nama kelompok mitra maksimal 80 karakter."),
    out: z
      .array(businessLineSchema)
      .max(20, "Maksimal 20 jenis barang keluar."),
    in: z.array(businessLineSchema).max(20, "Maksimal 20 jenis barang masuk."),
    note: z.string().trim().max(300, "Catatan maksimal 300 karakter.").optional(),
    /** Bagian uang; kosong berarti transaksi murni barter barang. */
    money_direction: z.enum(["keluar", "masuk"]).nullable().optional(),
    money_currency: z.enum(["putih", "merah"]).nullable().optional(),
    money_amount: z.coerce
      .number()
      .positive("Nominal uang harus lebih dari nol.")
      .max(9_999_999_999, "Nominal uang terlalu besar.")
      .nullable()
      .optional(),
  })
  .refine((value) => value.out.length + value.in.length > 0 || Boolean(value.money_amount), {
    message: "Isi minimal satu barang atau uang.",
    path: ["out"],
  })
  .refine(
    (value) => {
      const filled = [
        value.money_direction,
        value.money_currency,
        value.money_amount,
      ].filter((part) => part !== null && part !== undefined);
      return filled.length === 0 || filled.length === 3;
    },
    {
      message: "Uang harus lengkap: arah, jenis, dan nominal.",
      path: ["money_amount"],
    }
  );

export const decideBusinessDealSchema = z.object({
  deal_id: z.string().uuid("Transaksi bisnis tidak valid."),
  approve: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const businessDealIdSchema = z.object({
  deal_id: z.string().uuid("Transaksi bisnis tidak valid."),
});

export type BusinessLineInput = z.infer<typeof businessLineSchema>;
export type SubmitBusinessDealInput = z.infer<
  typeof submitBusinessDealSchema
>;

export type CraftingIngredientInput = z.infer<typeof craftingIngredientSchema>;
export type SaveCraftingRecipeInput = z.infer<typeof saveCraftingRecipeSchema>;
export type SubmitCraftingInput = z.infer<typeof submitCraftingSchema>;