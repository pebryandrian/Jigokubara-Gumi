"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Hammer, Loader2, Plus, Trash2 } from "lucide-react";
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
import { ItemPicker } from "@/components/crafting/item-picker";
import {
  ITEM_UNIT_LABELS,
  type CraftingRecipe,
  type ItemStock,
} from "@/types";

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

  function reset() {
    setError(null);
    setName(recipe?.name ?? "");
    setDescription(recipe?.description ?? "");
    setOutputItemId(recipe?.output_item_id ?? "");
    setOutputQuantity(String(recipe?.output_quantity ?? 1));
    setIsActive(recipe?.is_active ?? true);
    setSortOrder(String(recipe?.sort_order ?? 0));
    setRows(initialRows(recipe));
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
            <p className="text-[10px] text-muted-foreground">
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
              <p className="text-[10px] text-muted-foreground">
                Jumlah per satu kali craft, dalam satuan stok barang.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={addRow}
              className="h-7 gap-1 text-[11px]"
            >
              <Plus className="size-3.5" />
              Tambah bahan
            </Button>
          </div>

          <div className="space-y-2 rounded-lg border border-border/60 bg-background/30 p-2">
            {rows.map((row, index) => {
              const item = items.find((entry) => entry.id === row.item_id);
              const usedElsewhere = rows
                .filter((entry) => entry.key !== row.key)
                .map((entry) => entry.item_id)
                .filter(Boolean);

              return (
                <div key={row.key} className="flex items-center gap-2">
                  <span className="tnum w-4 shrink-0 text-center text-[10px] text-muted-foreground">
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
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[9px] text-muted-foreground">
                      {item ? ITEM_UNIT_LABELS[item.unit] : "—"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeRow(row.key)}
                    aria-label="Hapus bahan"
                    className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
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
