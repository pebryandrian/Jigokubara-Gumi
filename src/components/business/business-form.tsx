"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Handshake,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { submitBusinessDealAction } from "@/app/(dashboard)/bisnis/actions";
import { ItemPicker } from "@/components/inventory/item-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { formatNumber } from "@/lib/utils";
import type { BusinessDirection, ItemStock } from "@/types";

interface BusinessFormProps {
  items: ItemStock[];
}

interface Line {
  key: string;
  direction: BusinessDirection;
  itemId: string;
  quantity: string;
}

let counter = 0;
function nextKey() {
  counter += 1;
  return `line-${counter}`;
}

function pricePerPcs(item: ItemStock | null): number | null {
  if (!item) return null;
  const price = item.deposit_price ?? item.sell_price ?? item.sell_price_kotor;
  if (price === null || price === undefined) return null;
  const packSize = Math.max(1, item.pack_size ?? 1);
  return price / packSize;
}

export function BusinessForm({ items }: BusinessFormProps) {
  const router = useRouter();

  const [partner, setPartner] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([
    { key: nextKey(), direction: "keluar", itemId: "", quantity: "" },
    { key: nextKey(), direction: "masuk", itemId: "", quantity: "" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const itemMap = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items]
  );

  const outLines = lines.filter((line) => line.direction === "keluar");
  const inLines = lines.filter((line) => line.direction === "masuk");

  function valueOf(direction: BusinessDirection) {
    return lines
      .filter((line) => line.direction === direction)
      .reduce((total, line) => {
        const item = itemMap.get(line.itemId) ?? null;
        const price = pricePerPcs(item);
        const quantity = Number(line.quantity);
        if (price === null || !Number.isInteger(quantity) || quantity <= 0) {
          return total;
        }
        return total + price * quantity;
      }, 0);
  }

  const outValue = valueOf("keluar");
  const inValue = valueOf("masuk");
  const hasValue = outValue > 0 || inValue > 0;

  function addLine(direction: BusinessDirection) {
    setLines((current) => [
      ...current,
      { key: nextKey(), direction, itemId: "", quantity: "" },
    ]);
  }

  function updateLine(key: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  }

  function removeLine(key: string) {
    setLines((current) => current.filter((line) => line.key !== key));
  }

  function reset() {
    setPartner("");
    setNote("");
    setLines([
      { key: nextKey(), direction: "keluar", itemId: "", quantity: "" },
      { key: nextKey(), direction: "masuk", itemId: "", quantity: "" },
    ]);
    setError(null);
  }

  function validate(): string | null {
    if (partner.trim().length < 2) {
      return "Nama kelompok mitra minimal 2 karakter.";
    }
    if (partner.trim().length > 80) {
      return "Nama kelompok mitra maksimal 80 karakter.";
    }
    if (note.trim().length > 0 && note.trim().length < 5) {
      return "Catatan minimal 5 karakter atau kosongkan.";
    }

    const filled = lines.filter(
      (line) => line.itemId !== "" || line.quantity.trim() !== ""
    );

    if (filled.length === 0) {
      return "Isi minimal satu barang keluar atau masuk.";
    }

    for (const line of filled) {
      if (!line.itemId) return "Pilih barang pada setiap baris yang diisi.";
      const quantity = Number(line.quantity);
      if (!Number.isInteger(quantity) || quantity <= 0) {
        return "Jumlah barang harus bilangan bulat lebih dari 0.";
      }
      if (quantity > 999999) return "Jumlah barang melebihi batas wajar.";

      if (line.direction === "keluar") {
        const item = itemMap.get(line.itemId);
        if (item && quantity > item.available_stock) {
          return `Stok ${item.name} tidak cukup: tersedia ${formatNumber(
            item.available_stock
          )} ${STOCK_UNIT_LABEL}.`;
        }
      }
    }

    for (const direction of ["keluar", "masuk"] as BusinessDirection[]) {
      const ids = filled
        .filter((line) => line.direction === direction)
        .map((line) => line.itemId);
      if (new Set(ids).size !== ids.length) {
        return "Satu barang hanya boleh muncul sekali per arah.";
      }
    }

    return null;
  }

  function handleSubmit() {
    setError(null);
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }

    const filled = lines.filter(
      (line) => line.itemId !== "" && line.quantity.trim() !== ""
    );
    const toPayload = (direction: BusinessDirection) =>
      filled
        .filter((line) => line.direction === direction)
        .map((line) => ({
          item_id: line.itemId,
          quantity: Number(line.quantity),
        }));

    startTransition(async () => {
      const result = await submitBusinessDealAction({
        partner_name: partner.trim(),
        out: toPayload("keluar"),
        in: toPayload("masuk"),
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Transaksi bisnis dikirim.");
      reset();
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Handshake}
        title="Belum ada barang untuk Bisnis"
        description="Tambahkan Paketan Jamur, Paketan Singkong, Paketan Borax, barang Prepare, atau Attachment di Kelola Barang."
      />
    );
  }

  function renderSection(direction: BusinessDirection) {
    const rows = direction === "keluar" ? outLines : inLines;
    const isOut = direction === "keluar";

    return (
      <div className="space-y-2.5 rounded-xl border border-border bg-card/60 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`flex size-8 items-center justify-center rounded-md border ${
                isOut
                  ? "border-rose-400/30 bg-rose-400/10 text-rose-300"
                  : "border-status-approved/30 bg-status-approved/10 text-status-approved"
              }`}
            >
              {isOut ? (
                <ArrowUpRight className="size-4" />
              ) : (
                <ArrowDownLeft className="size-4" />
              )}
            </span>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {isOut ? "Barang keluar" : "Barang masuk"}
              </p>
              <p className="text-xs text-muted-foreground">
                {isOut ? "Kita serahkan ke mitra" : "Kita terima dari mitra"}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => addLine(direction)}
            className="h-8 gap-1.5 text-xs"
          >
            <Plus className="size-4" />
            Tambah
          </Button>
        </div>

        {rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
            Belum ada barang {isOut ? "keluar" : "masuk"}.
          </p>
        ) : (
          <div className="space-y-2">
            {rows.map((line) => {
              const item = itemMap.get(line.itemId) ?? null;
              const price = pricePerPcs(item);
              const quantity = Number(line.quantity);
              const subtotal =
                price !== null && Number.isInteger(quantity) && quantity > 0
                  ? price * quantity
                  : null;
              const overStock =
                isOut && item !== null && quantity > item.available_stock;

              return (
                <div
                  key={line.key}
                  className="rounded-lg border border-border/70 bg-background/30 p-2.5"
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <ItemPicker
                        items={items}
                        value={line.itemId}
                        onChange={(itemId) => updateLine(line.key, { itemId })}
                        excludeIds={rows
                          .filter((other) => other.key !== line.key)
                          .map((other) => other.itemId)
                          .filter(Boolean)}
                        placeholder="Pilih paketan, Prepare, atau Attachment…"
                        ariaLabel={`Barang ${isOut ? "keluar" : "masuk"}`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(line.key)}
                      aria-label="Hapus baris"
                      className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div className="w-28">
                      <Label className="text-[11px] tracking-wide text-muted-foreground uppercase">
                        Jumlah ({STOCK_UNIT_LABEL})
                      </Label>
                      <Input
                        inputMode="numeric"
                        value={line.quantity}
                        onChange={(event) =>
                          updateLine(line.key, { quantity: event.target.value })
                        }
                        placeholder="0"
                        aria-label="Jumlah"
                        className={`mt-1 h-9 border-border bg-secondary text-sm ${
                          overStock ? "border-destructive" : ""
                        }`}
                      />
                    </div>

                    <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                      {item ? (
                        <p>
                          Stok{" "}
                          <span className="tnum text-foreground">
                            {formatNumber(item.available_stock)}
                          </span>{" "}
                          {STOCK_UNIT_LABEL}
                          {price !== null ? (
                            <>
                              {" · "}
                              <Money
                                value={price}
                                className="text-muted-foreground"
                                mutedClassName="text-muted-foreground"
                              />
                              /{STOCK_UNIT_LABEL.toLowerCase()}
                            </>
                          ) : null}
                        </p>
                      ) : (
                        <p>Pilih barang untuk melihat stok.</p>
                      )}
                      {overStock ? (
                        <p className="text-destructive">
                          Melebihi stok tersedia.
                        </p>
                      ) : null}
                    </div>

                    <div className="text-right">
                      <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                        Subtotal
                      </p>
                      {subtotal === null ? (
                        <p className="text-sm text-muted-foreground">—</p>
                      ) : (
                        <Money
                          value={subtotal}
                          className={`text-sm font-semibold ${
                            isOut ? "text-rose-300" : "text-status-approved"
                          }`}
                          mutedClassName="text-sm"
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="business-partner" className="text-xs">
            Kelompok mitra <span className="text-gold">*</span>
          </Label>
          <Input
            id="business-partner"
            value={partner}
            onChange={(event) => setPartner(event.target.value)}
            placeholder="Contoh: Kelompok Utara"
            maxLength={80}
            className="h-10 border-border bg-secondary text-sm"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="business-note" className="text-xs">
            Catatan <span className="text-muted-foreground">(opsional)</span>
          </Label>
          <Textarea
            id="business-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Tukar paketan, sisa disepakati di luar."
            maxLength={300}
            rows={1}
            className="min-h-10 text-sm"
          />
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {renderSection("keluar")}
        {renderSection("masuk")}
      </div>

      <div className="rounded-xl border border-gold/25 bg-gold/[0.06] p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                Nilai keluar
              </p>
              <Money
                value={outValue}
                className="text-sm font-semibold text-rose-300"
                mutedClassName="text-sm"
              />
            </div>
            <div>
              <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                Nilai masuk
              </p>
              <Money
                value={inValue}
                className="text-sm font-semibold text-status-approved"
                mutedClassName="text-sm"
              />
            </div>
            {hasValue ? (
              <div>
                <p className="text-[11px] tracking-wide text-muted-foreground uppercase">
                  Selisih
                </p>
                <p className="text-sm font-semibold text-foreground">
                  {inValue === outValue ? (
                    "Seimbang"
                  ) : (
                    <>
                      {inValue > outValue ? "+" : "−"}
                      <Money
                        value={Math.abs(inValue - outValue)}
                        className="font-semibold text-foreground"
                        mutedClassName="text-sm"
                      />
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        {inValue > outValue ? "untung" : "kurang"}
                      </span>
                    </>
                  )}
                </p>
              </div>
            ) : null}
          </div>

          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isPending}
            className="h-10 w-full gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground sm:w-auto sm:px-5"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Handshake className="size-4" />
            )}
            Kirim transaksi bisnis
          </Button>
        </div>

        {hasValue ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Nilai memakai harga deposit/harga jual saat ini sebagai pembanding,
            bukan angka tagihan.
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
