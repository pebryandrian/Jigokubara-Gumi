"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ImagePlus,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createOrderAction } from "@/app/(dashboard)/order/actions";
import { submitDepositsAction } from "@/app/(dashboard)/deposits/actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Money } from "@/components/ui/money";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { CurrencyKind, ItemStock, OrderPaymentStatus } from "@/types";
import {
  STOCK_UNIT_LABEL,
  packEquivalent,
  priceUnitLabel,
  proportionalAmount,
} from "@/lib/stock";
import { formatNumber } from "@/lib/utils";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

interface DepositWithdrawFormProps {
  mode: "deposit" | "withdraw";
  items: ItemStock[];
}

interface Selection {
  quantity: string;
  currency: CurrencyKind;
}

const MODE_COPY = {
  deposit: {
    priceLabel: "Harga deposit",
    verb: "di-deposit",
    notePlaceholder:
      "Contoh: Deposit Disnaker hasil kerja malam, 3 paket bulu ayam.",
    submit: "Kirim deposit",
    success: "Deposit dikirim dan menunggu verifikasi.",
    emptyTitle: "Belum ada barang deposit",
    emptyBody: "Tandai barang di Kelola Barang sebagai barang setoran.",
  },
  withdraw: {
    priceLabel: "Harga jual",
    verb: "di-withdraw",
    notePlaceholder: "Contoh: Wd prepare perang lawan KKMC.",
    submit: "Kirim withdraw",
    success: "Permintaan withdraw dikirim. Stok sudah dicadangkan.",
    emptyTitle: "Belum ada barang yang dijual",
    emptyBody: "Tandai barang di Kelola Barang sebagai barang jual.",
  },
} as const;

/** Harga yang tersedia untuk sebuah barang. */
function priceOf(item: ItemStock, mode: "deposit" | "withdraw", currency: CurrencyKind) {
  if (mode === "deposit") return item.deposit_price;
  return currency === "kotor" ? item.sell_price_kotor : item.sell_price;
}

function defaultCurrency(item: ItemStock): CurrencyKind {
  if (item.sell_price !== null) return "bersih";
  if (item.sell_price_kotor !== null) return "kotor";
  return item.currency;
}

export function DepositWithdrawForm({
  mode,
  items,
}: DepositWithdrawFormProps) {
  const copy = MODE_COPY[mode];
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Record<string, Selection>>({});
  const [paymentStatus, setPaymentStatus] = useState<OrderPaymentStatus>(
    mode === "deposit" ? "hutang" : "lunas"
  );
  const [note, setNote] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        (item.subcategory ?? "").toLowerCase().includes(term) ||
        (item.category_name ?? "").toLowerCase().includes(term)
    );
  }, [items, search]);

  const selectedItems = useMemo(
    () =>
      Object.entries(selection)
        .map(([id, value]) => {
          const item = items.find((row) => row.id === id);
          const quantity = Number(value.quantity);
          if (!item || !Number.isInteger(quantity) || quantity <= 0) {
            return null;
          }
          return { item, quantity, currency: value.currency };
        })
        .filter(
          (row): row is { item: ItemStock; quantity: number; currency: CurrencyKind } =>
            row !== null
        ),
    [selection, items]
  );

  const totals = useMemo(() => {
    let bersih = 0;
    let kotor = 0;

    for (const { item, quantity, currency } of selectedItems) {
      const price = priceOf(item, mode, currency);
      if (price === null) continue;
      const amount =
        proportionalAmount(price, quantity, item.pack_size) ?? 0;
      if (mode === "withdraw" && currency === "kotor") {
        kotor += amount;
      } else {
        bersih += amount;
      }
    }

    return { bersih, kotor };
  }, [selectedItems, mode]);

  const selectedCount = selectedItems.length;

  /** Mata uang seluruh pilihan; "campur" bila berbeda antar barang. */
  const uniformCurrency: CurrencyKind | "campur" = useMemo(() => {
    if (selectedItems.length === 0) return "bersih";
    const first = selectedItems[0].currency;
    return selectedItems.every((row) => row.currency === first)
      ? first
      : "campur";
  }, [selectedItems]);

  /** Barang yang tidak punya harga pada mata uang tertentu tetap memakai harganya. */
  const currencyGaps = useMemo(() => {
    if (mode !== "withdraw" || uniformCurrency === "campur") return 0;
    return selectedItems.filter(
      (row) => priceOf(row.item, mode, uniformCurrency) === null
    ).length;
  }, [mode, selectedItems, uniformCurrency]);

  function setAllCurrency(currency: CurrencyKind) {
    setError(null);
    setSelection((prev) => {
      const next: Record<string, Selection> = {};
      for (const [id, value] of Object.entries(prev)) {
        const item = items.find((row) => row.id === id);
        next[id] =
          item && priceOf(item, mode, currency) === null
            ? value
            : { ...value, currency };
      }
      return next;
    });
  }

  function toggle(item: ItemStock) {
    setError(null);
    setSelection((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = { quantity: "1", currency: defaultCurrency(item) };
      }
      return next;
    });
  }

  function setQuantity(item: ItemStock, raw: string) {
    setSelection((prev) => ({
      ...prev,
      [item.id]: {
        quantity: raw,
        currency: prev[item.id]?.currency ?? defaultCurrency(item),
      },
    }));
  }

  function setCurrency(item: ItemStock, currency: CurrencyKind) {
    setSelection((prev) => ({
      ...prev,
      [item.id]: {
        quantity: prev[item.id]?.quantity ?? "1",
        currency,
      },
    }));
  }

  function clearAll() {
    setSelection({});
    setNote("");
    setPaymentStatus(mode === "deposit" ? "hutang" : "lunas");
    setProof(null);
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofPreview(null);
    setError(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleFile(file: File | null) {
    setError(null);

    if (!file) {
      setProof(null);
      if (proofPreview) URL.revokeObjectURL(proofPreview);
      setProofPreview(null);
      return;
    }

    if (!ACCEPTED.includes(file.type)) {
      setError("Bukti harus berupa gambar PNG, JPG, atau WEBP.");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      setError("Ukuran bukti maksimal 5 MB.");
      return;
    }

    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProof(file);
    setProofPreview(URL.createObjectURL(file));
  }

  async function uploadProof(file: File) {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) throw new Error("Sesi tidak valid. Silakan masuk ulang.");

    const extension =
      file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
      "jpg";
    const path = `${user.id}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("bukti")
      .upload(path, file, { contentType: file.type, upsert: false });

    if (uploadError) {
      throw new Error(
        "Bukti gagal diunggah. Coba lagi, atau kirim tanpa bukti bila masih bermasalah."
      );
    }

    return path;
  }

  function handleSubmit() {
    setError(null);

    if (selectedCount === 0) {
      setError("Pilih minimal satu barang.");
      return;
    }

    if (note.trim().length < 5) {
      setError("Catatan wajib diisi minimal 5 karakter.");
      return;
    }

    const noPrice = selectedItems.find(
      ({ item, currency }) => priceOf(item, mode, currency) === null
    );

    if (noPrice) {
      setError(
        `Harga ${noPrice.item.name} untuk ${noPrice.currency === "kotor" ? "Uang Merah" : "Uang Putih"} belum ditentukan.`
      );
      return;
    }

    const overStock = selectedItems.find(
      ({ item, quantity }) =>
        mode === "withdraw" && quantity > item.available_stock
    );

    if (overStock) {
      setError(
        `Jumlah ${overStock.item.name} melebihi stok tersedia (${formatNumber(overStock.item.available_stock)} ${
          overStock.item.is_bundle
            ? priceUnitLabel(overStock.item.unit)
            : STOCK_UNIT_LABEL
        }).`
      );
      return;
    }

    startTransition(async () => {
      let proofPath: string | undefined;

      try {
        if (proof) proofPath = await uploadProof(proof);
      } catch (uploadError) {
        setError(
          uploadError instanceof Error
            ? uploadError.message
            : "Bukti gagal diunggah."
        );
        return;
      }

      const result =
        mode === "deposit"
          ? await submitDepositsAction({
              items: selectedItems.map(({ item, quantity }) => ({
                item_id: item.id,
                quantity,
              })),
              note: note.trim(),
              proof_path: proofPath,
              payment_status: paymentStatus,
            })
          : await createOrderAction({
              items: selectedItems.map(({ item, quantity, currency }) => ({
                item_id: item.id,
                quantity,
                currency,
              })),
              note: note.trim(),
              proof_path: proofPath,
              payment_status: paymentStatus,
            });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? copy.success);
      clearAll();
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={mode === "deposit" ? ArrowDownToLine : ArrowUpFromLine}
        title={copy.emptyTitle}
        description={copy.emptyBody}
      />
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      {/* ---------- Daftar barang ---------- */}
      <div className="min-w-0 space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={`Cari barang untuk ${copy.verb}…`}
            className="h-9 border-border bg-card pl-9"
            aria-label="Cari barang"
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_18px_50px_-34px_rgba(0,0,0,0.95)]">
          {/* Kepala kolom: memperjelas arti tiap angka. */}
          <div className="hidden items-center gap-2.5 border-b border-border bg-secondary/60 px-3 py-1.5 text-[9px] tracking-[0.14em] text-muted-foreground uppercase sm:flex sm:gap-3 xl:gap-4">
            <span className="size-[18px] shrink-0" />
            <span className="size-8 shrink-0" />
            <span className="min-w-0 flex-1">Barang</span>
            <span className="w-20 shrink-0 text-right">Stok</span>
            <span className="w-[86px] shrink-0 text-right sm:w-[104px] xl:w-[124px]">
              {copy.priceLabel}
            </span>
            <span className="w-14 shrink-0 text-center sm:w-16">Jumlah</span>
            <span className="w-20 shrink-0 text-right">Subtotal</span>
          </div>

          {visible.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-muted-foreground">
              Tidak ada barang yang cocok dengan “{search}”.
            </div>
          ) : (
            <ul className="max-h-[26rem] divide-y divide-border overflow-y-auto lg:max-h-[calc(100vh-22rem)]">
              {visible.map((item) => {
                const active = Boolean(selection[item.id]);
                const current = selection[item.id];
                const quantity = current?.quantity ?? "";
                const currency = current?.currency ?? defaultCurrency(item);
                const price = priceOf(item, mode, currency);
                const parsed = Number(quantity);
                const subtotal =
                  price !== null && Number.isInteger(parsed) && parsed > 0
                    ? proportionalAmount(price, parsed, item.pack_size)
                    : null;
                const soldOut =
                  mode === "withdraw" && item.available_stock <= 0;
                const noDepositPrice =
                  mode === "deposit" && item.deposit_price === null;
                const disabled = soldOut || noDepositPrice;
                const overStock =
                  mode === "withdraw" &&
                  Number.isInteger(parsed) &&
                  parsed > item.available_stock;
                const dualPrice =
                  mode === "withdraw" &&
                  item.sell_price !== null &&
                  item.sell_price_kotor !== null;

                return (
                  <li
                    key={item.id}
                    className={`transition-colors ${
                      active
                        ? "bg-gold/[0.12] shadow-[inset_2px_0_0_0_var(--gold)]"
                        : disabled
                          ? ""
                          : "hover:bg-accent/70"
                    } ${disabled ? "opacity-60" : ""}`}
                  >
                    <div
                      onClick={(event) => {
                        if (disabled) return;
                        // Kontrol di dalam baris (centang, harga, jumlah)
                        // menangani kliknya sendiri agar tidak dobel.
                        const target = event.target as HTMLElement;
                        if (
                          target.closest(
                            "button, input, label, a, select, textarea"
                          )
                        ) {
                          return;
                        }
                        toggle(item);
                      }}
                      className={`flex items-center gap-2.5 px-3 py-2 sm:gap-3 xl:gap-4 ${
                        disabled ? "cursor-not-allowed" : "cursor-pointer"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(item);
                        }}
                        disabled={disabled}
                        aria-pressed={active}
                        aria-label={
                          active
                            ? `Batalkan pilihan ${item.name}`
                            : `Pilih ${item.name}`
                        }
                        className={`flex size-[18px] shrink-0 items-center justify-center rounded border transition-colors ${
                          active
                            ? "border-gold bg-gold text-[#0B0614]"
                            : "border-muted-foreground/45 bg-secondary text-transparent hover:border-gold hover:bg-gold/15"
                        } disabled:cursor-not-allowed`}
                      >
                        <Check className="size-3" strokeWidth={3} />
                      </button>

                      <ItemThumb
                        imagePath={item.image_path}
                        categoryName={item.category_name}
                        size="sm"
                        className="size-8"
                      />

                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs leading-tight font-medium text-foreground">
                          {item.name}
                        </p>
                        <p className="truncate text-[10px] text-muted-foreground">
                          {item.is_bundle
                            ? `${item.bundle_kind === "withdraw" ? "Paket siap ambil" : "Paket setoran"} · ${
                                (item.bundle_contents ?? [])
                                  .map(
                                    (part) =>
                                      `${part.item_name} ${formatNumber(part.quantity)}`
                                  )
                                  .join(", ") || item.pack_contents || "—"
                              }`
                            : soldOut
                              ? "Stok habis"
                              : noDepositPrice
                                ? "Harga belum diatur"
                                : item.category_name ?? "Tanpa kategori"}
                          {!soldOut && !noDepositPrice && !item.is_bundle ? (
                            <span className="sm:hidden">
                              {" · "}
                              <span className="tnum">
                                {formatNumber(item.available_pcs)}
                              </span>{" "}
                              pcs
                            </span>
                          ) : null}
                        </p>
                      </div>

                      <div className="hidden w-20 shrink-0 text-right sm:block">
                        <span className="tnum text-[11px] font-medium text-foreground">
                          {formatNumber(
                            item.is_bundle
                              ? item.bundle_available ?? 0
                              : item.available_pcs
                          )}
                        </span>
                        <span className="ml-0.5 text-[9px] text-muted-foreground">
                          {item.is_bundle ? "paket" : "pcs"}
                        </span>
                      </div>

                      <div className="w-[86px] shrink-0 text-right sm:w-[104px] xl:w-[124px]">
                        {dualPrice ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (disabled) return;
                                setCurrency(item, "bersih");
                              }}
                              className={`flex flex-col items-end gap-0 rounded px-1 py-0.5 leading-tight transition-colors xl:flex-row xl:items-baseline xl:gap-1 ${
                                currency === "bersih"
                                  ? "bg-gold/15 text-gold"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Money
                                value={item.sell_price}
                                className={`text-[10px] ${
                                  currency === "bersih" ? "font-semibold" : ""
                                }`}
                                showCurrency
                              />
                              <span className="text-[8px] uppercase">Putih</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (disabled) return;
                                setCurrency(item, "kotor");
                              }}
                              className={`flex flex-col items-end gap-0 rounded px-1 py-0.5 leading-tight transition-colors xl:flex-row xl:items-baseline xl:gap-1 ${
                                currency === "kotor"
                                  ? "bg-rose-400/15 text-rose-300"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Money
                                value={item.sell_price_kotor}
                                className={`text-[10px] ${
                                  currency === "kotor" ? "font-semibold" : ""
                                }`}
                                showCurrency
                              />
                              <span className="text-[8px] uppercase">Merah</span>
                            </button>
                          </div>
                        ) : price === null ? (
                          <span className="text-[10px] text-muted-foreground italic">
                            Belum diatur
                          </span>
                        ) : (
                          <span className="flex flex-col items-end">
                            <Money
                              value={price}
                              className={`text-[11px] font-medium ${
                                currency === "kotor" && mode === "withdraw"
                                  ? "text-rose-300"
                                  : "text-gold"
                              }`}
                              mutedClassName="text-[10px]"
                            />
                            <span className="text-[9px] text-muted-foreground uppercase">
                              {mode === "deposit"
                                ? `/ ${priceUnitLabel(item.unit)}`
                                : currency === "kotor"
                                  ? "Merah"
                                  : "Putih"}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="w-14 shrink-0 sm:w-16">
                        {active ? (
                          <Input
                            inputMode="numeric"
                            value={quantity}
                            onChange={(event) =>
                              setQuantity(item, event.target.value)
                            }
                            aria-label={`Jumlah ${item.name}`}
                            className={`h-7 border-border bg-secondary px-1 text-center text-[11px] ${
                              overStock ? "border-destructive" : ""
                            }`}
                          />
                        ) : (
                          <span className="block text-center text-[11px] text-muted-foreground/50">
                            —
                          </span>
                        )}
                      </div>

                      <div className="hidden w-20 shrink-0 text-right sm:block">
                        {subtotal === null ? (
                          <span className="text-[10px] text-muted-foreground">
                            —
                          </span>
                        ) : (
                          <Money
                            value={subtotal}
                            className="text-[11px] font-semibold text-foreground"
                            mutedClassName="text-[10px]"
                          />
                        )}
                      </div>
                    </div>

                    {overStock ? (
                      <p className="px-3 pb-2 pl-[3.25rem] text-[10px] text-destructive">
                        Melebihi stok ({formatNumber(item.available_stock)}{" "}
                        {item.is_bundle ? "paket" : STOCK_UNIT_LABEL}).
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="text-[10px] text-muted-foreground">
          {items.length} barang · klik baris untuk memilih.
        </p>
      </div>

      {/* ---------- Panel ringkasan ---------- */}
      <div className="surface-panel space-y-3 rounded-xl p-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className={`text-[10px] ${
              selectedCount > 0
                ? "border-gold/45 bg-gold/15 text-gold"
                : "border-border text-muted-foreground"
            }`}
          >
            {selectedCount} barang dipilih
          </Badge>
          {selectedCount > 0 ? (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-3" />
              Kosongkan
            </button>
          ) : null}
        </div>

        {selectedCount > 0 ? (
          <ul className="space-y-1 border-y border-border py-2">
            {selectedItems.map(({ item, quantity, currency }) => {
              const price = priceOf(item, mode, currency);
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-[10px]"
                >
                  <span className="min-w-0 truncate text-foreground">
                    <span className="tnum text-muted-foreground">
                      {quantity} {item.is_bundle ? "paket" : STOCK_UNIT_LABEL}×
                    </span>{" "}
                    {item.name}
                    {item.is_bundle ? (
                      <span className="block truncate text-[9px] text-muted-foreground">
                        Isi:{" "}
                        {(item.bundle_contents ?? [])
                          .map(
                            (part) =>
                              `${part.item_name} ${formatNumber(part.quantity)}`
                          )
                          .join(", ") || "—"}
                      </span>
                    ) : item.pack_size > 1 ? (
                      <span className="block truncate text-[9px] text-muted-foreground">
                        ≈ {formatNumber(packEquivalent(quantity, item.pack_size))}{" "}
                        {priceUnitLabel(item.unit)}
                      </span>
                    ) : null}
                    {mode === "withdraw" ? (
                      <span
                        className={
                          currency === "kotor"
                            ? "ml-1 text-rose-300"
                            : "ml-1 text-gold"
                        }
                      >
                        ({currency === "kotor" ? "Merah" : "Putih"})
                      </span>
                    ) : null}
                  </span>
                  <span className="tnum shrink-0 text-foreground">
                    {price === null ? (
                      "—"
                    ) : (
                      <Money
                        value={proportionalAmount(
                          price,
                          quantity,
                          item.pack_size
                        )}
                        className="text-[10px] font-medium"
                      />
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-y border-border py-3 text-[11px] text-muted-foreground">
            Belum ada barang dipilih.
          </p>
        )}

        <div className="space-y-1 rounded-lg border border-border bg-background/50 px-3 py-2">
          {totals.bersih > 0 ? (
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground">Uang Putih</span>
              <Money
                value={totals.bersih}
                className="text-sm font-semibold text-gold"
                mutedClassName="text-[11px]"
              />
            </div>
          ) : null}
          {totals.kotor > 0 ? (
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground">Uang Merah</span>
              <Money
                value={totals.kotor}
                className="text-sm font-semibold text-rose-300"
                mutedClassName="text-[11px]"
              />
            </div>
          ) : null}
          {totals.bersih === 0 && totals.kotor === 0 ? (
            <p className="text-[11px] text-muted-foreground">Total —</p>
          ) : null}
        </div>

        <div className="space-y-2 rounded-lg border border-border bg-background/50 px-3 py-2">
          <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
            Pembayaran
          </p>

          {mode === "withdraw" ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  Jenis uang
                </span>
                <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
                  <button
                    type="button"
                    onClick={() => setAllCurrency("bersih")}
                    disabled={selectedCount === 0}
                    aria-pressed={uniformCurrency === "bersih"}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      uniformCurrency === "bersih"
                        ? "bg-gold/20 text-gold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Uang Putih
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllCurrency("kotor")}
                    disabled={selectedCount === 0}
                    aria-pressed={uniformCurrency === "kotor"}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      uniformCurrency === "kotor"
                        ? "bg-rose-400/20 text-rose-300"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Uang Merah
                  </button>
                </div>
              </div>

              {uniformCurrency === "campur" ? (
                <p className="text-[10px] text-status-pending">
                  Campuran: sebagian dibayar Uang Putih, sebagian Uang Merah.
                </p>
              ) : null}
              {currencyGaps > 0 ? (
                <p className="text-[10px] text-muted-foreground">
                  {currencyGaps} barang tetap memakai harga{" "}
                  {uniformCurrency === "kotor" ? "Uang Putih" : "Uang Merah"}{" "}
                  karena harganya belum diatur.
                </p>
              ) : null}
            </>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">
              {mode === "withdraw" ? "Status" : "Nilai setoran"}
            </span>
            <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
              <button
                type="button"
                onClick={() => setPaymentStatus("lunas")}
                aria-pressed={paymentStatus === "lunas"}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  paymentStatus === "lunas"
                    ? "bg-status-approved/20 text-status-approved"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Lunas
              </button>
              <button
                type="button"
                onClick={() => setPaymentStatus("hutang")}
                aria-pressed={paymentStatus === "hutang"}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  paymentStatus === "hutang"
                    ? "bg-status-pending/20 text-status-pending"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Hutang
              </button>
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground">
            {mode === "withdraw"
              ? paymentStatus === "hutang"
                ? "Belum dibayar, Waka menandai lunas."
                : "Dibayar saat barang diambil."
              : paymentStatus === "hutang"
                ? "Masuk antrean Pendapatan."
                : "Tidak masuk antrean Pendapatan."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${mode}-note`} className="text-[11px]">
            Catatan (wajib)
          </Label>
          <Textarea
            id={`${mode}-note`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={copy.notePlaceholder}
            maxLength={300}
            rows={2}
            className="text-xs"
          />
          <p className="text-[9px] text-muted-foreground">
            {note.trim().length}/300 (minimal 5)
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px]">Bukti screenshot (opsional)</Label>

          {proofPreview ? (
            <div className="relative overflow-hidden rounded-lg border border-border bg-background/60">
              <Image
                src={proofPreview}
                alt="Pratinjau bukti"
                width={480}
                height={270}
                unoptimized
                className="max-h-28 w-full object-contain"
              />
              <button
                type="button"
                onClick={() => {
                  handleFile(null);
                  if (fileInput.current) fileInput.current.value = "";
                }}
                className="absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-destructive"
                aria-label="Hapus bukti"
              >
                <X className="size-3" />
              </button>
            </div>
          ) : (
            <label
              htmlFor={`${mode}-proof`}
              className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/35 bg-background/40 px-3 py-4 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.06]"
            >
              <ImagePlus className="size-4 text-gold/70" />
              <span className="text-[10px] text-foreground">
                Unggah screenshot
              </span>
              <span className="text-[9px] text-muted-foreground">
                PNG/JPG/WEBP · maks 5 MB
              </span>
            </label>
          )}

          <input
            ref={fileInput}
            id={`${mode}-proof`}
            type="file"
            accept={ACCEPTED.join(",")}
            className="sr-only"
            onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
          />
        </div>

        {error ? (
          <p className="text-[11px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <Button
          type="button"
          onClick={handleSubmit}
          disabled={isPending || selectedCount === 0}
          className="h-9 w-full gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
        >
          {isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : mode === "deposit" ? (
            <ArrowDownToLine className="size-4" />
          ) : (
            <ArrowUpFromLine className="size-4" />
          )}
          {copy.submit}
          {selectedCount > 0 ? ` (${selectedCount})` : ""}
        </Button>
      </div>
    </div>
  );
}
