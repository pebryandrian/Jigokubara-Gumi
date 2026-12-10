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
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  type ItemStock,
} from "@/types";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

interface DepositWithdrawFormProps {
  mode: "deposit" | "withdraw";
  items: ItemStock[];
}

interface Selection {
  quantity: string;
}

const MODE_COPY = {
  deposit: {
    priceLabel: "Harga deposit",
    action: "Deposit",
    verb: "di-deposit",
    notePlaceholder:
      "Contoh: Deposit Disnaker hasil kerja malam, 3 paket bulu ayam.",
    submit: "Kirim deposit",
    success: "Deposit dikirim dan menunggu verifikasi.",
  },
  withdraw: {
    priceLabel: "Harga jual",
    action: "Withdraw",
    verb: "di-withdraw",
    notePlaceholder: "Contoh: Wd prepare perang lawan KKMC.",
    submit: "Kirim withdraw",
    success: "Permintaan withdraw dikirim. Stok sudah dicadangkan.",
  },
} as const;

export function DepositWithdrawForm({
  mode,
  items,
}: DepositWithdrawFormProps) {
  const copy = MODE_COPY[mode];
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Record<string, Selection>>({});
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
          return { item, quantity };
        })
        .filter((row): row is { item: ItemStock; quantity: number } => row !== null),
    [selection, items]
  );

  const totals = useMemo(() => {
    let bersih = 0;
    let kotor = 0;
    let pcs = 0;

    for (const { item, quantity } of selectedItems) {
      const price = mode === "deposit" ? item.deposit_price : item.sell_price;
      if (price !== null) {
        if (mode === "withdraw" && item.currency === "kotor") {
          kotor += price * quantity;
        } else {
          bersih += price * quantity;
        }
      }
      pcs += quantity * Math.max(1, item.pack_size);
    }

    return { bersih, kotor, pcs };
  }, [selectedItems, mode]);

  const selectedCount = selectedItems.length;

  function toggle(item: ItemStock) {
    setError(null);
    setSelection((prev) => {
      const next = { ...prev };
      if (next[item.id]) {
        delete next[item.id];
      } else {
        next[item.id] = { quantity: "1" };
      }
      return next;
    });
  }

  function setQuantity(item: ItemStock, raw: string) {
    setSelection((prev) => ({
      ...prev,
      [item.id]: { quantity: raw },
    }));
  }

  function clearAll() {
    setSelection({});
    setNote("");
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

    const invalid = selectedItems.find(
      ({ item, quantity }) =>
        mode === "withdraw" && quantity > item.available_stock
    );

    if (invalid) {
      setError(
        `Jumlah ${invalid.item.name} melebihi stok tersedia (${invalid.item.available_stock} ${ITEM_UNIT_LABELS[invalid.item.unit]}).`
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

      const payload = {
        items: selectedItems.map(({ item, quantity }) => ({
          item_id: item.id,
          quantity,
        })),
        note: note.trim(),
        proof_path: proofPath,
      };

      const result =
        mode === "deposit"
          ? await submitDepositsAction(payload)
          : await createOrderAction(payload);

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
        title={
          mode === "deposit"
            ? "Belum ada barang deposit"
            : "Belum ada barang yang dijual"
        }
        description={
          mode === "deposit"
            ? "Pengelola perlu menandai barang Disnaker atau Barang Haram di Kelola Barang."
            : "Barang Prepare, Attachment, atau Alat Rampok/Heist akan muncul di sini."
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={`Cari barang untuk ${copy.verb}…`}
          className="h-9 pl-9"
          aria-label="Cari barang"
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-border/70">
        <div className="hidden items-center gap-3 border-b border-border/60 bg-background/40 px-4 py-2.5 text-[10px] tracking-[0.16em] text-muted-foreground uppercase sm:flex">
          <span className="w-5" />
          <span className="flex-1">Barang</span>
          <span className="w-24 text-right">Stok</span>
          <span className="w-32 text-right">{copy.priceLabel}</span>
          <span className="w-24 text-center">Jumlah</span>
          <span className="w-28 text-right">Subtotal</span>
        </div>

        {visible.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-muted-foreground">
            Tidak ada barang yang cocok dengan “{search}”.
          </div>
        ) : (
          <ul className="divide-y divide-border/50">
            {visible.map((item) => {
              const active = Boolean(selection[item.id]);
              const quantity = selection[item.id]?.quantity ?? "";
              const price =
                mode === "deposit" ? item.deposit_price : item.sell_price;
              const parsed = Number(quantity);
              const subtotal =
                price !== null && Number.isInteger(parsed) && parsed > 0
                  ? price * parsed
                  : null;
              const disabled =
                (mode === "deposit" && item.deposit_price === null) ||
                (mode === "withdraw" && item.available_stock <= 0);
              const overStock =
                mode === "withdraw" &&
                Number.isInteger(parsed) &&
                parsed > item.available_stock;

              return (
                <li
                  key={item.id}
                  className={`transition-colors ${
                    active ? "bg-gold/[0.06]" : "hover:bg-background/40"
                  } ${disabled ? "opacity-55" : ""}`}
                >
                  <div className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-3 sm:px-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggle(item)}
                        disabled={disabled}
                        aria-pressed={active}
                        aria-label={
                          active
                            ? `Batalkan pilihan ${item.name}`
                            : `Pilih ${item.name}`
                        }
                        className={`flex size-5 shrink-0 items-center justify-center rounded border transition-colors ${
                          active
                            ? "border-gold bg-gold text-[#0B0614]"
                            : "border-border/80 bg-background/40 text-transparent hover:border-gold/50"
                        } disabled:cursor-not-allowed`}
                      >
                        <Check className="size-3.5" strokeWidth={3} />
                      </button>

                      <ItemThumb
                        imagePath={item.image_path}
                        categoryName={item.category_name}
                        size="sm"
                      />

                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-foreground">
                          {item.name}
                        </p>
                        <p className="truncate text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                          {item.category_name ?? "Tanpa kategori"}
                          {item.pack_size > 1
                            ? ` · 1 ${ITEM_UNIT_LABELS[item.unit].toLowerCase()} = ${item.pack_size} pcs`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pl-8 sm:flex-nowrap sm:pl-0">
                      <div className="w-24 text-left sm:text-right">
                        <span className="tnum text-xs font-medium text-foreground">
                          {item.available_pcs}
                        </span>
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          Pcs
                        </span>
                      </div>

                      <div className="w-32 text-left sm:text-right">
                        {price === null ? (
                          <span className="text-[10px] text-muted-foreground italic">
                            Belum ditentukan
                          </span>
                        ) : (
                          <>
                            <Money
                              value={price}
                              className="text-xs font-medium text-gold"
                              mutedClassName="text-[10px]"
                            />
                            {mode === "withdraw" ? (
                              <span className="ml-1 text-[9px] text-muted-foreground uppercase">
                                {CURRENCY_LABELS[item.currency]}
                              </span>
                            ) : (
                              <span className="ml-1 text-[9px] text-muted-foreground uppercase">
                                / {ITEM_UNIT_LABELS[item.unit]}
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <div className="w-24">
                        <Input
                          inputMode="numeric"
                          value={quantity}
                          disabled={!active}
                          onChange={(event) =>
                            setQuantity(item, event.target.value)
                          }
                          aria-label={`Jumlah ${item.name}`}
                          className={`h-8 text-center text-xs ${
                            overStock ? "border-destructive" : ""
                          }`}
                        />
                      </div>

                      <div className="w-28 text-right">
                        {subtotal === null ? (
                          <span className="text-[10px] text-muted-foreground">
                            —
                          </span>
                        ) : (
                          <Money
                            value={subtotal}
                            className="text-xs font-semibold text-foreground"
                            mutedClassName="text-[10px]"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {disabled ? (
                    <p className="px-4 pb-3 pl-16 text-[10px] text-muted-foreground">
                      {mode === "deposit"
                        ? "Harga deposit belum diatur — hubungi pengelola."
                        : "Stok habis — tidak dapat di-withdraw."}
                    </p>
                  ) : overStock ? (
                    <p className="px-4 pb-3 pl-16 text-[10px] text-destructive">
                      Melebihi stok tersedia ({item.available_stock}{" "}
                      {ITEM_UNIT_LABELS[item.unit]}).
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-gold/20 bg-gold/[0.04] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="border-gold/30 bg-gold/10 text-[10px] text-gold"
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

          <div className="flex items-center gap-3 text-right">
            {totals.bersih > 0 ? (
              <span className="text-[10px] text-muted-foreground">
                Total{" "}
                <Money
                  value={totals.bersih}
                  className="text-sm font-semibold text-gold"
                  mutedClassName="text-[10px]"
                />
              </span>
            ) : null}
            {totals.kotor > 0 ? (
              <span className="text-[10px] text-muted-foreground">
                Uang Merah{" "}
                <Money
                  value={totals.kotor}
                  className="text-sm font-semibold text-rose-300"
                  mutedClassName="text-[10px]"
                />
              </span>
            ) : null}
            {totals.bersih === 0 && totals.kotor === 0 ? (
              <span className="text-[10px] text-muted-foreground">
                {selectedCount === 0
                  ? "Belum ada barang dipilih"
                  : "Harga belum ditentukan"}
              </span>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor={`${mode}-note`}>Catatan (wajib)</Label>
            <Textarea
              id={`${mode}-note`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={copy.notePlaceholder}
              maxLength={300}
              rows={3}
            />
            <p className="text-[10px] text-muted-foreground">
              {note.trim().length}/300 karakter (minimal 5). Catatan ini yang
              dibaca Waka saat meninjau.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor={`${mode}-proof`}>Bukti screenshot (opsional)</Label>

            {proofPreview ? (
              <div className="relative overflow-hidden rounded-lg border border-border/70 bg-background/40">
                <Image
                  src={proofPreview}
                  alt="Pratinjau bukti"
                  width={640}
                  height={360}
                  unoptimized
                  className="max-h-40 w-full object-contain"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleFile(null);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                  className="absolute top-2 right-2 inline-flex size-6 items-center justify-center rounded-full border border-border/70 bg-background/90 text-muted-foreground hover:text-destructive"
                  aria-label="Hapus bukti"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : (
              <label
                htmlFor={`${mode}-proof`}
                className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/80 bg-background/30 px-4 py-6 text-center transition-colors hover:border-gold/40"
              >
                <ImagePlus className="size-5 text-gold/70" />
                <span className="text-[11px] text-foreground">
                  Unggah screenshot bukti
                </span>
                <span className="text-[10px] text-muted-foreground">
                  PNG, JPG, atau WEBP · maksimal 5 MB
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
        </div>

        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] text-muted-foreground">
            {mode === "deposit"
              ? "Stok brankas dan pendapatanmu bertambah setelah Waka memverifikasi."
              : "Stok dicadangkan saat dikirim, lalu Waka menyetujui withdraw."}
          </p>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isPending || selectedCount === 0}
            className="h-9 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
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
    </div>
  );
}
