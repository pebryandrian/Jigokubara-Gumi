"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Hammer,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { submitCraftingAction } from "@/app/(dashboard)/crafting/actions";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ITEM_UNIT_LABELS, type CraftingRecipe } from "@/types";
import { formatNumber } from "@/lib/utils";

interface CraftingFormProps {
  recipes: CraftingRecipe[];
}

export function CraftingForm({ recipes }: CraftingFormProps) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [batches, setBatches] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return recipes;
    return recipes.filter(
      (recipe) =>
        recipe.name.toLowerCase().includes(term) ||
        recipe.output_item_name.toLowerCase().includes(term) ||
        recipe.ingredients.some((ingredient) =>
          ingredient.item_name.toLowerCase().includes(term)
        )
    );
  }, [recipes, search]);

  const selected = recipes.find((recipe) => recipe.id === selectedId) ?? null;
  const parsedBatches = Number(batches);
  const validBatches =
    Number.isInteger(parsedBatches) && parsedBatches > 0 && parsedBatches <= 999;

  const requirements = useMemo(() => {
    if (!selected) return [];
    const multiplier = validBatches ? parsedBatches : 0;

    return selected.ingredients.map((ingredient) => {
      const needed = ingredient.quantity * multiplier;
      return {
        ...ingredient,
        needed,
        shortage: needed > ingredient.available_stock,
      };
    });
  }, [selected, parsedBatches, validBatches]);

  const hasShortage = requirements.some((row) => row.shortage);
  const outputTotal = selected ? selected.output_quantity * (validBatches ? parsedBatches : 0) : 0;

  function selectRecipe(recipe: CraftingRecipe) {
    setError(null);
    setSelectedId(recipe.id);
    setBatches("1");
  }

  function clear() {
    setSelectedId(null);
    setBatches("1");
    setNote("");
    setError(null);
  }

  function handleSubmit() {
    setError(null);

    if (!selected) {
      setError("Pilih resep crafting terlebih dahulu.");
      return;
    }
    if (!validBatches) {
      setError("Jumlah craft harus bilangan bulat antara 1 dan 999.");
      return;
    }
    if (hasShortage) {
      setError("Stok bahan belum cukup. Kurangi jumlah craft.");
      return;
    }
    if (note.trim().length > 0 && note.trim().length < 5) {
      setError("Catatan minimal 5 karakter atau kosongkan.");
      return;
    }

    startTransition(async () => {
      const result = await submitCraftingAction({
        recipe_id: selected.id,
        batches: parsedBatches,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan crafting dikirim.");
      clear();
      router.refresh();
    });
  }

  if (recipes.length === 0) {
    return (
      <EmptyState
        icon={Hammer}
        title="Belum ada resep crafting"
        description="Waka atau Oyabun perlu menambahkan resep crafting terlebih dahulu."
      />
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <div className="min-w-0 space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari resep, hasil, atau bahan…"
            className="h-9 border-border bg-card pl-9"
            aria-label="Cari resep crafting"
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_18px_50px_-34px_rgba(0,0,0,0.95)]">
          {visible.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-muted-foreground">
              Tidak ada resep yang cocok dengan “{search}”.
            </div>
          ) : (
            <ul className="max-h-[30rem] divide-y divide-border overflow-y-auto lg:max-h-[calc(100vh-22rem)]">
              {visible.map((recipe) => {
                const active = recipe.id === selectedId;
                const enough = recipe.ingredients.every(
                  (ingredient) => ingredient.available_stock >= ingredient.quantity
                );

                return (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      onClick={() => selectRecipe(recipe)}
                      className={`flex w-full items-center gap-3 px-3 py-3 text-left transition-colors ${
                        active
                          ? "bg-gold/[0.12] shadow-[inset_2px_0_0_0_var(--gold)]"
                          : "hover:bg-accent/70"
                      }`}
                    >
                      <ItemThumb
                        imagePath={recipe.output_image}
                        size="sm"
                        className="size-9"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-foreground">
                          {recipe.name}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                          Hasil {formatNumber(recipe.output_quantity)}{" "}
                          {ITEM_UNIT_LABELS[recipe.output_unit]} ·{" "}
                          {recipe.ingredients.length} bahan
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={`shrink-0 text-[9px] ${
                          enough
                            ? "border-status-approved/35 bg-status-approved/10 text-status-approved"
                            : "border-status-pending/35 bg-status-pending/10 text-status-pending"
                        }`}
                      >
                        {enough ? "Bahan cukup" : "Bahan kurang"}
                      </Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="text-[10px] text-muted-foreground">
          {recipes.length} resep aktif
        </p>
      </div>

      <div className="surface-panel space-y-3 rounded-xl p-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <Badge
            variant="outline"
            className={`text-[10px] ${
              selected
                ? "border-gold/45 bg-gold/15 text-gold"
                : "border-border text-muted-foreground"
            }`}
          >
            {selected ? "Resep dipilih" : "Belum dipilih"}
          </Badge>
          {selected ? (
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive"
            >
              <X className="size-3" />
              Batal
            </button>
          ) : null}
        </div>

        {selected ? (
          <>
            <div className="rounded-lg border border-gold/25 bg-gold/[0.06] px-3 py-2.5">
              <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                Hasil crafting
              </p>
              <div className="mt-1 flex items-center gap-2">
                <ItemThumb
                  imagePath={selected.output_image}
                  size="sm"
                  className="size-9"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {selected.output_item_name}
                  </p>
                  <p className="text-[11px] text-gold">
                    {validBatches
                      ? `${formatNumber(outputTotal)} ${ITEM_UNIT_LABELS[selected.output_unit]}`
                      : "—"}
                  </p>
                </div>
              </div>
              {selected.description ? (
                <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
                  {selected.description}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crafting-batches" className="text-[11px]">
                Jumlah craft
              </Label>
              <Input
                id="crafting-batches"
                inputMode="numeric"
                value={batches}
                onChange={(event) => setBatches(event.target.value)}
                className="h-8 border-border bg-secondary text-xs"
              />
              <p className="text-[9px] text-muted-foreground">
                Satu craft menghasilkan {formatNumber(selected.output_quantity)}{" "}
                {ITEM_UNIT_LABELS[selected.output_unit]}.
              </p>
            </div>

            <div className="space-y-1.5 border-y border-border py-2">
              <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                Bahan
              </p>
              {requirements.map((ingredient) => (
                <div
                  key={ingredient.id}
                  className="flex items-center justify-between gap-2 text-[10px]"
                >
                  <span className="min-w-0 truncate text-foreground">
                    {ingredient.item_name}
                  </span>
                  <span
                    className={`tnum shrink-0 ${
                      ingredient.shortage
                        ? "font-medium text-destructive"
                        : "text-muted-foreground"
                    }`}
                  >
                    {formatNumber(ingredient.needed)} /{" "}
                    {formatNumber(ingredient.available_stock)}{" "}
                    {ITEM_UNIT_LABELS[ingredient.unit]}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crafting-note" className="text-[11px]">
                Catatan (opsional)
              </Label>
              <Textarea
                id="crafting-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Contoh: Crafting untuk prepare perang malam ini."
                maxLength={300}
                rows={2}
                className="text-xs"
              />
            </div>

            <div className="rounded-lg border border-border bg-background/50 px-3 py-2 text-[10px] leading-relaxed text-muted-foreground">
              Saat disetujui Waka, bahan otomatis di-withdraw dari brankas dan
              hasil crafting otomatis di-deposit ke stok.
            </div>

            {error ? (
              <p className="text-[11px] text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isPending || !validBatches || hasShortage}
              className="h-9 w-full gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Hammer className="size-4" />
              )}
              Kirim permintaan crafting
            </Button>
          </>
        ) : (
          <>
            <p className="border-y border-border py-3 text-[11px] text-muted-foreground">
              Belum ada resep dipilih.
            </p>
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <ArrowUpFromLine className="size-3.5 text-rose-300" />
              Bahan keluar dari brankas
            </div>
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <ArrowDownToLine className="size-3.5 text-status-approved" />
              Hasil masuk ke brankas
            </div>
          </>
        )}
      </div>
    </div>
  );
}
