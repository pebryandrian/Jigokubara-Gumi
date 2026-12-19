"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  Boxes,
  Check,
  Clock3,
  ImagePlus,
  Loader2,
  Package,
  Search,
  ShoppingBasket,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createOrderAction } from "@/app/(dashboard)/order/actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CurrencyKind, ItemStock, OrderPaymentStatus } from "@/types";
import { STOCK_UNIT_LABEL, proportionalAmount } from "@/lib/stock";
import { formatNumber } from "@/lib/utils";
import { staggerStyle } from "@/lib/stagger";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

type Kind = "satuan" | "paket" | "preorder";
type Availability = "semua" | "siap" | "kosong";

interface CartLine {
  quantity: string;
  currency: CurrencyKind;
  /** Baris preorder: boleh melebihi stok dan tidak mencadangkan stok. */
  preorder: boolean;
}

interface PrepareCatalogProps {
  items: ItemStock[];
}

function priceOf(item: ItemStock, currency: CurrencyKind) {
  return currency === "kotor" ? item.sell_price_kotor : item.sell_price;
}

function defaultCurrency(item: ItemStock): CurrencyKind {
  if (item.sell_price !== null) return "bersih";
  if (item.sell_price_kotor !== null) return "kotor";
  return item.currency;
}

/** Stok dalam satuan transaksi: paket untuk bundle, pcs untuk barang satuan. */
function stockOf(item: ItemStock) {
  return item.is_bundle ? (item.bundle_available ?? 0) : item.available_pcs;
}

function stockUnit(item: ItemStock) {
  return item.is_bundle ? "paket" : STOCK_UNIT_LABEL;
}

function groupLabel(item: ItemStock) {
  return item.subcategory?.trim() || item.category_name || "Lainnya";
}

/**
 * Urutan kategori pada etalase.
 *
 * Senjata, vest (armor), lalu peluru tampil lebih dulu karena paling sering
 * dicari; alat heist dan attachment diletakkan di belakang.
 */
const CATEGORY_ORDER = [
  "Senjata",
  "Vest",
  "Armor",
  "Peluru",
  "Amunisi",
  "Paket",
  "Attachment",
  "Alat Rampok/Heist",
];

function categoryRank(name: string) {
  const index = CATEGORY_ORDER.indexOf(name);
  return index === -1 ? CATEGORY_ORDER.length : index;
}

/**
 * Etalase withdraw prepare.
 *
 * Tampil sebagai kartu seperti etalase, dengan keranjang yang menempel di
 * bawah layar. Barang Disnaker dan Barang Haram tidak masuk ke sini — keduanya
 * punya tab sendiri di /order.
 */
export function PrepareCatalog({ items }: PrepareCatalogProps) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<Kind>("satuan");
  const [availability, setAvailability] = useState<Availability>("semua");
  const [category, setCategory] = useState("Semua");
  const [search, setSearch] = useState("");
  const [searchDraft, setSearchDraft] = useState("");

  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [proof, setProof] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] =
    useState<OrderPaymentStatus>("lunas");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const kategori = useMemo(() => {
    const names = new Set(items.map(groupLabel));
    return [
      "Semua",
      ...[...names].sort(
        (a, b) => categoryRank(a) - categoryRank(b) || a.localeCompare(b, "id")
      ),
    ];
  }, [items]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const isPreorder = kind === "preorder";

    const matches = items.filter((item) => {
      if (isPreorder) {
        // Preorder hanya untuk senjata satuan (bukan paket).
        if (item.is_bundle) return false;
        if (groupLabel(item) !== "Senjata") return false;
      } else if (kind === "paket" ? !item.is_bundle : item.is_bundle) {
        return false;
      }

      if (category !== "Semua" && groupLabel(item) !== category) return false;

      const stock = stockOf(item);
      // Preorder sengaja menampilkan barang kosong; filter ketersediaan
      // tidak berlaku agar semua senjata tetap terlihat.
      if (!isPreorder) {
        if (availability === "siap" && stock <= 0) return false;
        if (availability === "kosong" && stock > 0) return false;
      }

      if (!term) return true;
      return (
        item.name.toLowerCase().includes(term) ||
        groupLabel(item).toLowerCase().includes(term)
      );
    });

    // Urutkan per kategori (senjata → vest → peluru → … → alat heist),
    // lalu nama barang di dalam kategori yang sama.
    return matches.sort((a, b) => {
      const rankA = categoryRank(groupLabel(a));
      const rankB = categoryRank(groupLabel(b));
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name, "id");
    });
  }, [items, kind, category, availability, search]);

  const satuanCount = items.filter((item) => !item.is_bundle).length;
  const paketCount = items.filter((item) => item.is_bundle).length;
  const siapCount = items.filter((item) => stockOf(item) > 0).length;
  const senjataCount = items.filter(
    (item) => !item.is_bundle && groupLabel(item) === "Senjata"
  ).length;

  const lines = useMemo(
    () =>
      Object.entries(cart)
        .map(([id, value]) => {
          const item = items.find((row) => row.id === id);
          const quantity = Number(value.quantity);
          if (!item || !Number.isInteger(quantity) || quantity <= 0) return null;
          return {
            item,
            quantity,
            currency: value.currency,
            preorder: value.preorder,
          };
        })
        .filter(
          (
            row
          ): row is {
            item: ItemStock;
            quantity: number;
            currency: CurrencyKind;
            preorder: boolean;
          } => row !== null
        ),
    [cart, items]
  );

  const totals = useMemo(() => {
    let putih = 0;
    let merah = 0;

    for (const { item, quantity, currency } of lines) {
      const price = priceOf(item, currency);
      if (price === null) continue;
      const amount = proportionalAmount(price, quantity, item.pack_size) ?? 0;
      if (currency === "kotor") merah += amount;
      else putih += amount;
    }

    return { putih, merah };
  }, [lines]);

  const lineCount = lines.length;

  function addToCart(item: ItemStock) {
    setError(null);
    setCart((prev) => ({
      ...prev,
      [item.id]: {
        quantity: prev[item.id]?.quantity ?? "1",
        currency: prev[item.id]?.currency ?? defaultCurrency(item),
        // Barang yang ditambahkan dari tab preorder ditandai preorder.
        preorder: prev[item.id]?.preorder ?? kind === "preorder",
      },
    }));
  }

  function removeFromCart(item: ItemStock) {
    setCart((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
  }

  function setQuantity(item: ItemStock, raw: string) {
    setCart((prev) => ({
      ...prev,
      [item.id]: {
        quantity: raw,
        currency: prev[item.id]?.currency ?? defaultCurrency(item),
        preorder: prev[item.id]?.preorder ?? kind === "preorder",
      },
    }));
  }

  function setCurrency(item: ItemStock, currency: CurrencyKind) {
    setCart((prev) => ({
      ...prev,
      [item.id]: {
        quantity: prev[item.id]?.quantity ?? "1",
        currency,
        preorder: prev[item.id]?.preorder ?? kind === "preorder",
      },
    }));
  }

  function resetCheckout() {
    setNote("");
    setPaymentStatus("lunas");
    setProof(null);
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofPreview(null);
    setError(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function clearCart() {
    setCart({});
    resetCheckout();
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

    if (lineCount === 0) {
      setError("Keranjang masih kosong.");
      return;
    }
    if (note.trim().length < 5) {
      setError("Catatan wajib diisi minimal 5 karakter.");
      return;
    }

    const noPrice = lines.find(
      ({ item, currency }) => priceOf(item, currency) === null
    );
    if (noPrice) {
      setError(
        `Harga ${noPrice.item.name} untuk ${
          noPrice.currency === "kotor" ? "Uang Merah" : "Uang Putih"
        } belum ditentukan.`
      );
      return;
    }

    const overStock = lines.find(
      ({ item, quantity, preorder }) =>
        !preorder && quantity > stockOf(item)
    );
    if (overStock) {
      setError(
        `Jumlah ${overStock.item.name} melebihi stok tersedia (${formatNumber(
          stockOf(overStock.item)
        )} ${stockUnit(overStock.item)}).`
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

      const result = await createOrderAction({
        items: lines.map(({ item, quantity, currency, preorder }) => ({
          item_id: item.id,
          quantity,
          currency,
          preorder,
        })),
        note: note.trim(),
        proof_path: proofPath,
        payment_status: paymentStatus,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(
        result.message ?? "Permintaan withdraw dikirim. Stok sudah dicadangkan."
      );
      setOpen(false);
      clearCart();
      router.refresh();
    });
  }

  return (
    <>
      <div className="space-y-5 pb-28">
        {/* ---------- Pemisah satuan / paket / preorder ---------- */}
        <div className="inline-flex flex-wrap gap-1 rounded-full border border-border bg-secondary p-1">
          {(
            [
              { value: "satuan" as const, label: "Item Satuan", count: satuanCount },
              { value: "paket" as const, label: "Paket & Bundle", count: paketCount },
              {
                value: "preorder" as const,
                label: "Preorder Senjata",
                count: senjataCount,
              },
            ]
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setKind(option.value)}
              aria-pressed={kind === option.value}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                kind === option.value
                  ? option.value === "preorder"
                    ? "bg-gold/15 text-gold shadow-sm"
                    : "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {option.label}
              <span className="tnum rounded-full bg-foreground/10 px-1.5 text-[11px]">
                {option.count}
              </span>
            </button>
          ))}
        </div>

        {kind === "preorder" ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-gold/35 bg-[color-mix(in_oklab,var(--card),var(--gold)_12%)] px-3 py-2.5">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-gold" />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <span className="font-medium text-gold">Preorder</span> — semua
              senjata bisa dipesan walau stok kosong. Stok tidak dicadangkan;
              barang baru dipotong saat Waka menyetujui. Bila stok belum cukup,
              permintaan ditolak sampai stok ditambah.
            </p>
          </div>
        ) : null}

        {/* ---------- Ketersediaan (tidak relevan untuk preorder) ---------- */}
        {kind === "preorder" ? null : (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { value: "semua" as const, label: "Semua Barang", count: items.length },
                { value: "siap" as const, label: "Siap Ambil", count: siapCount },
                {
                  value: "kosong" as const,
                  label: "Stok Habis",
                  count: items.length - siapCount,
                },
              ]
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setAvailability(option.value)}
                aria-pressed={availability === option.value}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  availability === option.value
                    ? "border-gold/55 bg-[color-mix(in_oklab,var(--card),var(--gold)_18%)] text-gold"
                    : "border-border bg-card text-muted-foreground hover:border-gold/35 hover:text-foreground"
                }`}
              >
                {option.label}
                <span className="tnum text-[11px] opacity-80">
                  ({option.count})
                </span>
              </button>
            ))}
          </div>
        )}

        {/* ---------- Pencarian ---------- */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") setSearch(searchDraft);
              }}
              placeholder="Cari nama barang…"
              aria-label="Cari nama barang"
              className="h-10 border-border bg-card pl-9"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setSearch(searchDraft)}
            className="h-10 px-5"
          >
            Cari
          </Button>
        </div>

        {/* ---------- Kategori ---------- */}
        <div className="flex flex-wrap items-center gap-2">
          {kategori.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => setCategory(name)}
              aria-pressed={category === name}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                category === name
                  ? "border-gold/55 bg-[color-mix(in_oklab,var(--card),var(--gold)_18%)] text-gold"
                  : "border-border bg-card text-muted-foreground hover:border-gold/35 hover:text-foreground"
              }`}
            >
              {name}
            </button>
          ))}
        </div>

        {/* ---------- Kartu barang ---------- */}
        {filtered.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title="Tidak ada barang pada filter ini"
            description="Coba ubah kategori, ketersediaan, atau kata kunci."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((item, index) => {
              const line = cart[item.id];
              const active = Boolean(line);
              const currency = line?.currency ?? defaultCurrency(item);
              const price = priceOf(item, currency);
              const stock = stockOf(item);
              const soldOut = stock <= 0;
              const noPrice = price === null;
              // Preorder boleh walau stok kosong; harga tetap wajib ada.
              const isPreorderLine = line?.preorder ?? kind === "preorder";
              const disabled = noPrice || (soldOut && !isPreorderLine);
              const quantity = line?.quantity ?? "1";
              const parsed = Number(quantity);
              const subtotal =
                price !== null && Number.isInteger(parsed) && parsed > 0
                  ? proportionalAmount(price, parsed, item.pack_size)
                  : null;
              const overStock =
                !isPreorderLine && Number.isInteger(parsed) && parsed > stock;
              const dualPrice =
                item.sell_price !== null && item.sell_price_kotor !== null;

              return (
                <article
                  key={item.id}
                  style={staggerStyle(index)}
                  className={`stagger-item relative flex flex-col gap-3 rounded-xl p-3.5 transition-colors ${
                    active
                      ? // Latar harus solid: `bg-gold/..` saja akan menimpa
                        // `bg-card` sehingga pola seigaiha di body tembus dan
                        // seluruh isi kartu terlihat menyatu dengan halaman.
                        // Gradien emas dipakai agar kartu terpilih tetap lebih
                        // terang daripada kartu biasa (surface-panel).
                        "border border-gold/70 bg-[linear-gradient(160deg,color-mix(in_oklab,var(--secondary),var(--gold)_18%),color-mix(in_oklab,var(--card),var(--gold)_9%))] ring-1 ring-gold/25"
                      : // Solid `surface-panel` seperti kartu halaman lain.
                        // Latar tembus pandang membuat pola seigaiha di body
                        // ikut terlihat, sehingga kartu menyatu dengan halaman.
                        disabled
                        ? "surface-panel border-border/60"
                        : "surface-panel border-gold/20 hover:border-gold/45"
                  }`}
                >
                  {active ? (
                    <span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-gold text-[#0B0614]">
                      <Check className="size-3.5" strokeWidth={3} />
                    </span>
                  ) : soldOut && !isPreorderLine ? (
                    <span className="absolute top-3 right-3 rounded-md bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-destructive uppercase">
                      Stok habis
                    </span>
                  ) : isPreorderLine ? (
                    <span className="absolute top-3 right-3 rounded-md border border-gold/40 bg-gold/12 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-gold uppercase">
                      PO
                    </span>
                  ) : null}

                  <div className="flex items-start gap-3">
                    <ItemThumb
                      imagePath={item.image_path}
                      categoryName={item.category_name}
                      size="lg"
                      className="shrink-0"
                    />
                    <div className="min-w-0 pr-14">
                      <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                        {groupLabel(item)}
                      </p>
                      <h3 className="mt-0.5 truncate text-sm font-semibold text-foreground">
                        {item.name}
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        {soldOut && isPreorderLine ? (
                          <span className="text-status-pending">
                            Stok kosong · bisa dipesan lewat preorder
                          </span>
                        ) : (
                          <>
                            Stok {formatNumber(stock)} {stockUnit(item)}
                            {item.is_bundle ? " · Paket" : ""}
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {item.is_bundle && (item.bundle_contents ?? []).length > 0 ? (
                    <div className="rounded-lg border border-border/70 bg-background/40 px-2.5 py-2">
                      <p className="mb-1 text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                        Rincian komponen
                      </p>
                      <ul className="space-y-0.5">
                        {(item.bundle_contents ?? []).map((part) => (
                          <li
                            key={part.item_id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="truncate text-foreground">
                              {part.item_name}
                            </span>
                            <span className="tnum shrink-0 text-muted-foreground">
                              × {formatNumber(part.quantity)} pcs
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="mt-auto space-y-2">
                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <p className="text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                          Harga
                        </p>
                        {price === null ? (
                          <p className="text-sm text-muted-foreground">
                            Tanpa harga
                          </p>
                        ) : (
                          <Money
                            value={price}
                            className="text-base font-semibold text-gold"
                            mutedClassName="text-xs"
                          />
                        )}
                      </div>

                      {dualPrice ? (
                        <div className="flex rounded-md border border-border/70 bg-background/60 p-0.5">
                          {(
                            [
                              { value: "bersih" as const, label: "Putih" },
                              { value: "kotor" as const, label: "Merah" },
                            ]
                          ).map((option) => (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => setCurrency(item, option.value)}
                              disabled={disabled}
                              aria-pressed={currency === option.value}
                              className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed ${
                                currency === option.value
                                  ? option.value === "kotor"
                                    ? "bg-rose-400/20 text-rose-300"
                                    : "bg-gold/20 text-gold"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {option.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {active ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <div
                            className={`flex flex-1 items-center rounded-md border bg-background transition-colors ${
                              overStock
                                ? "border-destructive/70"
                                : "border-gold/30 focus-within:border-gold/70"
                            }`}
                          >
                            <Input
                              inputMode="numeric"
                              value={quantity}
                              onChange={(event) =>
                                setQuantity(item, event.target.value)
                              }
                              aria-label={`Jumlah ${item.name}`}
                              className="h-9 border-0 bg-transparent px-2 text-center text-base font-semibold text-foreground shadow-none focus-visible:ring-0 dark:bg-transparent"
                            />
                          </div>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {stockUnit(item)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeFromCart(item)}
                            aria-label={`Hapus ${item.name} dari keranjang`}
                            className="h-9 shrink-0 px-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                        <p className="flex items-center justify-between text-[11px]">
                          <span className="flex items-center gap-1.5 text-muted-foreground">
                            Subtotal
                            {line?.preorder ? (
                              <span className="rounded border border-gold/40 bg-gold/12 px-1 py-px text-[11px] font-semibold tracking-wide text-gold uppercase">
                                PO
                              </span>
                            ) : null}
                          </span>
                          {subtotal === null ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <Money
                              value={subtotal}
                              className="font-medium text-foreground"
                              mutedClassName="text-[11px]"
                            />
                          )}
                        </p>
                        {line?.preorder && soldOut ? (
                          <p className="text-[11px] text-status-pending">
                            Stok kosong — dipesan sebagai preorder.
                          </p>
                        ) : null}
                        {overStock ? (
                          <p className="text-[11px] text-destructive">
                            Melebihi stok ({formatNumber(stock)}{" "}
                            {stockUnit(item)}).
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => addToCart(item)}
                          disabled={disabled}
                          className="h-9 w-full gap-1.5 border border-gold/50 bg-gold/10 text-xs font-semibold text-gold hover:border-gold/80 hover:bg-gold/20 disabled:border-border/70 disabled:bg-secondary/60 disabled:text-muted-foreground disabled:opacity-100"
                        >
                          <ShoppingBasket className="size-3.5" />
                          Tambah ke Keranjang
                        </Button>
                        {/* Tanpa harga tombol memang dimatikan, termasuk di tab
                            preorder: total pesanan butuh harga. Jelaskan alasannya
                            agar tidak terlihat seperti bug stok. */}
                        {noPrice ? (
                          <p className="text-[11px] leading-relaxed text-status-pending">
                            Harga belum diisi di Kelola Barang.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* ---------- Keranjang menempel ---------- */}
      {lineCount > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="relative flex size-10 items-center justify-center rounded-lg border border-gold/30 bg-gold/10">
                <ShoppingBasket className="size-5 text-gold" />
                <span className="tnum absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-gold text-[11px] font-bold text-[#0B0614]">
                  {lineCount}
                </span>
              </span>
              <div>
                <p className="text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
                  {lineCount} barang dalam keranjang
                </p>
                <div className="flex flex-wrap items-baseline gap-2">
                  {totals.putih > 0 ? (
                    <Money
                      value={totals.putih}
                      className="text-sm font-semibold text-gold"
                      mutedClassName="text-[11px]"
                    />
                  ) : null}
                  {totals.merah > 0 ? (
                    <Money
                      value={totals.merah}
                      className="text-sm font-semibold text-rose-300"
                      mutedClassName="text-[11px]"
                    />
                  ) : null}
                  {totals.putih === 0 && totals.merah === 0 ? (
                    <span className="text-sm text-muted-foreground">—</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearCart}
                className="h-9 gap-1.5 text-xs text-muted-foreground hover:text-destructive"
              >
                <X className="size-3.5" />
                Kosongkan
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setError(null);
                  setOpen(true);
                }}
                className="h-9 gap-1.5 bg-gold text-xs text-[#0B0614] hover:bg-[#c5a133]"
              >
                Checkout Permintaan
                <Package className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------- Dialog checkout ---------- */}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (isPending) return;
          setOpen(value);
          if (!value) resetCheckout();
          else setError(null);
        }}
      >
        <DialogContent className="surface-panel max-h-[90vh] overflow-y-auto border-gold/20 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Checkout permintaan</DialogTitle>
            <DialogDescription>
              {lineCount} barang akan diminta.
              {lines.some((row) => row.preorder)
                ? " Baris bertanda PO tidak mencadangkan stok dan baru dipotong saat disetujui."
                : " Stok dicadangkan begitu permintaan dikirim."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5 border-y border-border py-2.5">
            {lines.map(({ item, quantity, currency, preorder }) => {
              const price = priceOf(item, currency);
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="min-w-0 truncate text-foreground">
                    <span className="tnum text-muted-foreground">
                      {formatNumber(quantity)} {stockUnit(item)}×
                    </span>{" "}
                    {item.name}
                    {preorder ? (
                      <span className="ml-1 rounded border border-gold/40 bg-gold/12 px-1 py-px text-[11px] font-semibold tracking-wide text-gold uppercase">
                        PO
                      </span>
                    ) : null}
                    {item.sell_price !== null && item.sell_price_kotor !== null ? (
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
                  <span className="tnum shrink-0">
                    {price === null ? (
                      "—"
                    ) : (
                      <Money
                        value={proportionalAmount(
                          price,
                          quantity,
                          item.pack_size
                        )}
                        className="text-xs font-medium"
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-background/50 px-3 py-2">
            <span className="text-xs text-muted-foreground">Total</span>
            <span className="flex flex-wrap items-baseline justify-end gap-2">
              {totals.putih > 0 ? (
                <Money
                  value={totals.putih}
                  className="text-sm font-semibold text-gold"
                  mutedClassName="text-[11px]"
                />
              ) : null}
              {totals.merah > 0 ? (
                <Money
                  value={totals.merah}
                  className="text-sm font-semibold text-rose-300"
                  mutedClassName="text-[11px]"
                />
              ) : null}
            </span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="po-note" className="text-xs">
              Catatan (wajib)
            </Label>
            <Textarea
              id="po-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Contoh: Wd prepare perang lawan KKMC."
              maxLength={300}
              rows={2}
              className="text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              {note.trim().length}/300 (minimal 5)
            </p>
          </div>

          <div className="space-y-2">
            <Label className="text-xs">Bukti screenshot (opsional)</Label>
            {proofPreview ? (
              <div className="relative overflow-hidden rounded-lg border border-border bg-background/60">
                <Image
                  src={proofPreview}
                  alt="Pratinjau bukti"
                  width={480}
                  height={240}
                  unoptimized
                  className="h-auto w-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleFile(null);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                  className="absolute top-2 right-2 rounded-md bg-background/90 p-1.5 text-muted-foreground hover:text-destructive"
                  aria-label="Hapus bukti"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-background/40 px-3 py-4 text-xs text-muted-foreground transition-colors hover:border-gold/40 hover:text-gold"
              >
                <ImagePlus className="size-4" />
                Pilih gambar bukti
              </button>
            )}
            <input
              ref={fileInput}
              type="file"
              accept={ACCEPTED.join(",")}
              className="hidden"
              onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs">Status pembayaran</Label>
            <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
              {(
                [
                  { value: "lunas" as const, label: "Lunas" },
                  { value: "hutang" as const, label: "Hutang" },
                ]
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setPaymentStatus(option.value)}
                  aria-pressed={paymentStatus === option.value}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    paymentStatus === option.value
                      ? option.value === "lunas"
                        ? "bg-status-approved/20 text-status-approved"
                        : "bg-status-pending/20 text-status-pending"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {paymentStatus === "hutang"
                ? "Belum dibayar; Waka menandai lunas nanti."
                : "Dibayar saat barang diambil."}
            </p>
          </div>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isPending}
              className="gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Package className="size-4" />
              )}
              Kirim permintaan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lineCount === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {filtered.length} barang tampil · pilih barang untuk memulai
          permintaan.
        </p>
      ) : null}
    </>
  );
}
