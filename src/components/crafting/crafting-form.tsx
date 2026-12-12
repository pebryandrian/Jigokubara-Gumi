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
import { type CraftingRecipe } from "@/types";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { formatNumber } from "@/lib/utils";

interface CraftingFormProps {
  recipes: CraftingRecipe[];
}

export function CraftingForm({ recipes }: CraftingFormProps) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [plannedPcs, setPlannedPcs] = useState("");
  const [actualOutput, setActualOutput] = useState("");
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

  // Input utama dalam pcs. Jumlah craft hanya dipakai untuk menghitung bahan,
  // karena satu kali craft selalu memakai bahan sebesar satu resep penuh.
  const perCraft = selected?.output_quantity ?? 0;
  const parsedPcs = Number(plannedPcs);
  const validPcs =
    plannedPcs.trim() !== "" &&
    Number.isInteger(parsedPcs) &&
    parsedPcs > 0 &&
    parsedPcs <= 999999;
  const batches =
    validPcs && perCraft > 0 ? Math.ceil(parsedPcs / perCraft) : 0;
  const validBatches = batches >= 1 && batches <= 999;
  const roundedUp =
    validPcs && perCraft > 0 && parsedPcs % perCraft !== 0;

  const requirements = useMemo(() => {
    if (!selected) return [];
    const multiplier = validBatches ? batches : 0;

    return selected.ingredients.map((ingredient) => {
      const needed = ingredient.quantity * multiplier;
      return {
        ...ingredient,
        needed,
        shortage: needed > ingredient.available_stock,
      };
    });
  }, [selected, batches, validBatches]);

  const hasShortage = requirements.some((row) => row.shortage);
  const estimate = batches * perCraft;

  const parsedActual = Number(actualOutput);
  const validActual =
    actualOutput.trim() !== "" &&
    Number.isInteger(parsedActual) &&
    parsedActual >= 0 &&
    parsedActual <= 999999;
  const actualIsAboveEstimate =
    validActual && estimate > 0 && parsedActual > estimate;

  function selectRecipe(recipe: CraftingRecipe) {
    setError(null);
    setSelectedId(recipe.id);
    setPlannedPcs(String(recipe.output_quantity));
    setActualOutput("");
  }

  function clear() {
    setSelectedId(null);
    setPlannedPcs("");
    setActualOutput("");
    setNote("");
    setError(null);
  }

  function handleSubmit() {
    setError(null);

    if (!selected) {
      setError("Pilih resep crafting terlebih dahulu.");
      return;
    }
    if (!validPcs) {
      setError("Jumlah hasil craft harus bilangan bulat lebih dari 0 pcs.");
      return;
    }
    if (!validBatches) {
      setError("Jumlah pcs terlalu besar untuk satu laporan.");
      return;
    }
    if (hasShortage) {
      setError("Stok bahan belum cukup. Kurangi jumlah pcs.");
      return;
    }
    if (!validActual) {
      setError("Isi hasil jadi dalam pcs (boleh 0 bila semua gagal).");
      return;
    }
    if (parsedActual === 0 && note.trim().length === 0) {
      setError("Semua gagal? Tulis catatan agar peninjau tahu penyebabnya.");
      return;
    }
    if (note.trim().length > 0 && note.trim().length < 5) {
      setError("Catatan minimal 5 karakter atau kosongkan.");
      return;
    }

    startTransition(async () => {
      const result = await submitCraftingAction({
        recipe_id: selected.id,
        batches,
        actual_output: parsedActual,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Laporan crafting dikirim.");
      clear();
      router.refresh();
    });
  }

  if (recipes.length === 0) {
    return (
      <EmptyState
        icon={Hammer}
        title="Belum ada resep crafting"
        description="Waka atau Oyabun perlu menambahkan resep di tab Resep. Bila resep sudah ada, muat ulang halaman."
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => router.refresh()}
            className="h-8 gap-1.5 text-xs"
          >
            Muat ulang
          </Button>
        }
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
            <div className="space-y-3 px-4 py-10 text-center text-xs text-muted-foreground">
              <p>Tidak ada resep yang cocok dengan “{search}”.</p>
              <button
                type="button"
                onClick={() => setSearch("")}
                className="inline-flex items-center gap-1.5 rounded-md border border-gold/35 bg-gold/10 px-2.5 py-1.5 text-xs text-gold transition-colors hover:bg-gold/15"
              >
                <X className="size-3.5" />
                Hapus pencarian
              </button>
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
                          {STOCK_UNIT_LABEL} ·{" "}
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
              <p className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                Barang hasil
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
                  <p className="text-xs text-muted-foreground">
                    {validPcs ? (
                      <>
                        Target{" "}
                        <span className="font-medium text-gold">
                          {formatNumber(parsedPcs)} {STOCK_UNIT_LABEL}
                        </span>
                      </>
                    ) : (
                      "Isi jumlah pcs di bawah."
                    )}
                  </p>
                </div>
              </div>
              {selected.description ? (
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {selected.description}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crafting-pcs" className="text-xs">
                Jumlah hasil craft
              </Label>
              <div className="relative">
                <Input
                  id="crafting-pcs"
                  inputMode="numeric"
                  value={plannedPcs}
                  onChange={(event) => setPlannedPcs(event.target.value)}
                  placeholder="Total pcs"
                  className="h-9 border-border bg-secondary pr-12 text-sm"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
                  {STOCK_UNIT_LABEL}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Total pcs yang dicraft. Bahan dihitung otomatis.
              </p>
              {roundedUp && validBatches ? (
                <p className="text-[11px] text-status-pending">
                  Bahan dihitung untuk {batches}× resep penuh.
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crafting-actual" className="text-xs">
                Hasil jadi <span className="text-gold">*</span>
              </Label>
              <div className="relative">
                <Input
                  id="crafting-actual"
                  inputMode="numeric"
                  value={actualOutput}
                  onChange={(event) => setActualOutput(event.target.value)}
                  placeholder="Pcs yang didapat"
                  className="h-9 border-gold/35 bg-secondary pr-12 text-sm"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
                  {STOCK_UNIT_LABEL}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Isi 0 bila semua gagal. Jumlah ini yang masuk ke brankas.
              </p>
              {actualIsAboveEstimate ? (
                <p className="text-[11px] text-status-pending">
                  Di atas target ({formatNumber(estimate)}). Peninjau akan
                  memeriksa laporan ini.
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5 border-y border-border py-2">
              <p className="text-xs tracking-[0.14em] text-muted-foreground uppercase">
                Bahan terpakai
              </p>
              {requirements.map((ingredient) => (
                <div
                  key={ingredient.id}
                  className="flex items-center justify-between gap-2 text-xs"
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
                    {STOCK_UNIT_LABEL}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crafting-note" className="text-xs">
                Catatan{" "}
                {validActual && parsedActual === 0 ? (
                  <span className="text-gold">*</span>
                ) : (
                  <span className="text-muted-foreground">(opsional)</span>
                )}
              </Label>
              <Textarea
                id="crafting-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Contoh: dari 672 pcs, hanya 500 pcs yang jadi."
                maxLength={300}
                rows={2}
                className="text-sm"
              />
            </div>

            <div className="rounded-lg border border-border bg-background/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              Bahan dipotong dan hasil jadi masuk brankas setelah Waka
              memverifikasi laporan.
            </div>

            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <Button
              type="button"
              onClick={handleSubmit}
              disabled={
                isPending ||
                !validBatches ||
                hasShortage ||
                !validActual ||
                (parsedActual === 0 && note.trim().length === 0)
              }
              className="h-9 w-full gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Hammer className="size-4" />
              )}
               Kirim laporan crafting
            </Button>
          </>
        ) : (
          <>
            <p className="border-y border-border py-3 text-xs text-muted-foreground">
              Pilih resep untuk melihat bahan dan hasilnya.
            </p>
            <div className="space-y-1.5 rounded-lg border border-border bg-background/40 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">Urutan kerja</p>
              <p>1. Crafting di dalam game memakai bahan resep.</p>
              <p>2. Laporkan hasil nyata yang didapat di sini.</p>
              <p>3. Setelah Waka verifikasi, stok menyesuaikan.</p>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ArrowUpFromLine className="size-3.5 text-rose-300" />
              Bahan keluar dari brankas
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ArrowDownToLine className="size-3.5 text-status-approved" />
              Hasil jadi masuk ke brankas
            </div>
          </>
        )}
      </div>
    </div>
  );
}
