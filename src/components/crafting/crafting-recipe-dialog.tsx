"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Hammer,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { saveCraftingRecipeAction } from "@/app/(dashboard)/crafting/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ItemPicker } from "@/components/inventory/item-picker";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import type { CraftingRecipe, ItemStock } from "@/types";

interface CraftingRecipeDialogProps {
  items: ItemStock[];
  recipe?: CraftingRecipe;
  trigger: ReactNode;
}

interface IngredientRow {
  key: string;
  item_id: string;
  quantity: string;
}

let rowCounter = 0;

function nextKey() {
  rowCounter += 1;
  return `row-${rowCounter}`;
}

function initialRows(recipe?: CraftingRecipe): IngredientRow[] {
  if (recipe && recipe.ingredients.length > 0) {
    return recipe.ingredients.map((ingredient) => ({
      key: ingredient.id,
      item_id: ingredient.item_id,
      quantity: String(ingredient.quantity),
    }));
  }
  return [{ key: nextKey(), item_id: "", quantity: "1" }];
}

export function CraftingRecipeDialog({
  items,
  recipe,
  trigger,
}: CraftingRecipeDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState(recipe?.name ?? "");
  const [description, setDescription] = useState(recipe?.description ?? "");
  const [outputItemId, setOutputItemId] = useState(
    recipe?.output_item_id ?? ""
  );
  const [outputQuantity, setOutputQuantity] = useState(
    String(recipe?.output_quantity ?? 1)
  );
  const [isActive, setIsActive] = useState(recipe?.is_active ?? true);
  const [sortOrder, setSortOrder] = useState(String(recipe?.sort_order ?? 0));
  const [rows, setRows] = useState<IngredientRow[]>(initialRows(recipe));
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);

  function reset() {
    setError(null);
    setName(recipe?.name ?? "");
    setDescription(recipe?.description ?? "");
    setOutputItemId(recipe?.output_item_id ?? "");
    setOutputQuantity(String(recipe?.output_quantity ?? 1));
    setIsActive(recipe?.is_active ?? true);
    setSortOrder(String(recipe?.sort_order ?? 0));
    setRows(initialRows(recipe));
    setDragKey(null);
    setOverKey(null);
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) reset();
    else setError(null);
  }

  function setRow(key: string, patch: Partial<IngredientRow>) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row))
    );
  }

  function addRow() {
    setRows((prev) => [
      ...prev,
      { key: nextKey(), item_id: "", quantity: "1" },
    ]);
  }

  function removeRow(key: string) {
    setRows((prev) => {
      const next = prev.filter((row) => row.key !== key);
      return next.length > 0
        ? next
        : [{ key: nextKey(), item_id: "", quantity: "1" }];
    });
  }

  /** Pindahkan bahan dari satu posisi ke posisi lain (drag & tombol panah). */
  function moveRow(fromKey: string, toKey: string) {
    if (fromKey === toKey) return;
    setRows((prev) => {
      const from = prev.findIndex((row) => row.key === fromKey);
      const to = prev.findIndex((row) => row.key === toKey);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function moveRowBy(key: string, delta: -1 | 1) {
    setRows((prev) => {
      const index = prev.findIndex((row) => row.key === key);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function endDrag() {
    setDragKey(null);
    setOverKey(null);
  }

  function handleSubmit() {
    setError(null);

    if (name.trim().length < 2) {
      setError("Nama resep minimal 2 karakter.");
      return;
    }
    if (!outputItemId) {
      setError("Pilih barang hasil crafting.");
      return;
    }

    const outputQty = Number(outputQuantity);
    if (!Number.isInteger(outputQty) || outputQty <= 0) {
      setError("Hasil per craft harus bilangan bulat lebih dari nol.");
      return;
    }

    const ingredients = rows
      .filter((row) => row.item_id && Number(row.quantity) > 0)
      .map((row) => ({
        item_id: row.item_id,
        quantity: Number(row.quantity),
      }));

    if (ingredients.length === 0) {
      setError("Isi minimal satu bahan dengan jumlah lebih dari nol.");
      return;
    }

    const unique = new Set(ingredients.map((row) => row.item_id));
    if (unique.size !== ingredients.length) {
      setError("Bahan yang sama tidak boleh dipilih dua kali.");
      return;
    }
    if (unique.has(outputItemId)) {
      setError("Barang hasil tidak boleh menjadi bahan resepnya sendiri.");
      return;
    }

    startTransition(async () => {
      const result = await saveCraftingRecipeAction({
        id: recipe?.id ?? null,
        name: name.trim(),
        description: description.trim() || undefined,
        output_item_id: outputItemId,
        output_quantity: outputQty,
        ingredients,
        is_active: isActive,
        sort_order: Number(sortOrder) || 0,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Resep crafting disimpan.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel max-h-[92vh] overflow-y-auto border-gold/20 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Hammer className="size-4 text-gold" />
            {recipe ? "Ubah resep crafting" : "Resep crafting baru"}
          </DialogTitle>
          <DialogDescription>
            Tentukan bahan yang di-withdraw dari brankas dan hasil yang
            di-deposit setelah crafting disetujui.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="crafting-recipe-name">Nama resep</Label>
            <Input
              id="crafting-recipe-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Small Armor 1Hilux"
              maxLength={100}
            />
          </div>

          <div className="space-y-2">
            <Label>Barang hasil</Label>
            <ItemPicker
              items={items}
              value={outputItemId}
              onChange={setOutputItemId}
              placeholder="Pilih barang hasil"
              ariaLabel="Pilih barang hasil crafting"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="crafting-output-qty">Hasil per craft</Label>
            <Input
              id="crafting-output-qty"
              inputMode="numeric"
              value={outputQuantity}
              onChange={(event) => setOutputQuantity(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Contoh: 27 berarti satu kali craft menghasilkan 27 barang.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="crafting-sort">Urutan tampil</Label>
            <Input
              id="crafting-sort"
              inputMode="numeric"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 self-end text-xs text-foreground">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="size-4 accent-gold"
            />
            Resep aktif dan bisa dipakai anggota
          </label>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="crafting-description">Deskripsi (opsional)</Label>
            <Textarea
              id="crafting-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Catatan singkat tentang resep ini."
              maxLength={500}
              rows={2}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-foreground">
                Bahan yang di-withdraw
              </p>
              <p className="text-xs text-muted-foreground">
                Jumlah per satu kali craft, dalam satuan stok barang. Seret
                pegangan untuk mengubah urutan.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addRow}
              className="h-8 gap-1 text-xs"
            >
              <Plus className="size-4" />
              Tambah bahan
            </Button>
          </div>

          <div className="space-y-2 rounded-lg border border-border/60 bg-background/30 p-2">
            {rows.map((row, index) => {
              const usedElsewhere = rows
                .filter((entry) => entry.key !== row.key)
                .map((entry) => entry.item_id)
                .filter(Boolean);
              const isDragging = dragKey === row.key;
              const isDropTarget =
                overKey === row.key && dragKey !== null && dragKey !== row.key;

              return (
                <div
                  key={row.key}
                  draggable
                  onDragStart={(event) => {
                    setDragKey(row.key);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", row.key);
                    const el = event.currentTarget as HTMLElement;
                    if (event.dataTransfer.setDragImage && el) {
                      event.dataTransfer.setDragImage(el, 16, 16);
                    }
                  }}
                  onDragOver={(event) => {
                    if (!dragKey || dragKey === row.key) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (overKey !== row.key) setOverKey(row.key);
                  }}
                  onDragLeave={() => {
                    if (overKey === row.key) setOverKey(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const fromKey =
                      dragKey || event.dataTransfer.getData("text/plain");
                    if (fromKey) moveRow(fromKey, row.key);
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                  className={`flex items-center gap-2 rounded-md border px-1 py-1 transition-colors ${
                    isDragging
                      ? "border-gold/50 bg-gold/[0.07] opacity-70"
                      : isDropTarget
                        ? "border-gold/60 bg-gold/[0.05]"
                        : "border-transparent"
                  }`}
                >
                  <span
                    className="flex size-7 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
                    title="Seret untuk mengubah urutan"
                    aria-hidden="true"
                  >
                    <GripVertical className="size-4" />
                  </span>
                  <span
                    className="tnum flex size-5 shrink-0 items-center justify-center rounded bg-secondary text-xs font-medium text-muted-foreground"
                    aria-label={`Urutan ke-${index + 1}`}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <ItemPicker
                      items={items}
                      value={row.item_id}
                      onChange={(value) => setRow(row.key, { item_id: value })}
                      excludeIds={[
                        ...usedElsewhere,
                        ...(outputItemId ? [outputItemId] : []),
                      ]}
                      placeholder="Cari dan pilih bahan…"
                      ariaLabel={`Bahan ke-${index + 1}`}
                    />
                  </div>
                  <div className="relative w-24 shrink-0">
                    <Input
                      inputMode="numeric"
                      value={row.quantity}
                      onChange={(event) =>
                        setRow(row.key, { quantity: event.target.value })
                      }
                      aria-label={`Jumlah bahan ke-${index + 1}`}
                      className="h-9 pr-11 text-right"
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">
                      {STOCK_UNIT_LABEL}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => moveRowBy(row.key, -1)}
                      disabled={index === 0}
                      aria-label="Naikkan urutan bahan"
                      title="Naikkan"
                      className="hidden size-7 text-muted-foreground hover:text-gold sm:inline-flex"
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => moveRowBy(row.key, 1)}
                      disabled={index === rows.length - 1}
                      aria-label="Turunkan urutan bahan"
                      title="Turunkan"
                      className="hidden size-7 text-muted-foreground hover:text-gold sm:inline-flex"
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(row.key)}
                      aria-label="Hapus bahan"
                      className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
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
            onClick={() => handleOpenChange(false)}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isPending}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Hammer className="size-4" />
            )}
            {recipe ? "Simpan perubahan" : "Tambah resep"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
