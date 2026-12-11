import { Hammer, Pencil, Plus } from "lucide-react";
import { CraftingRecipeDialog } from "@/components/crafting/crafting-recipe-dialog";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ITEM_UNIT_LABELS, type CraftingRecipe, type ItemStock } from "@/types";
import { formatNumber } from "@/lib/utils";

interface CraftingRecipeManagerProps {
  recipes: CraftingRecipe[];
  items: ItemStock[];
}

export function CraftingRecipeManager({
  recipes,
  items,
}: CraftingRecipeManagerProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-foreground">
            {recipes.length} resep crafting
          </p>
          <p className="text-[11px] text-muted-foreground">
            Resep menentukan bahan yang di-withdraw dan hasil yang di-deposit
            setelah disetujui.
          </p>
        </div>
        <CraftingRecipeDialog
          items={items}
          trigger={
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133]"
            >
              <Plus className="size-3.5" />
              Resep baru
            </Button>
          }
        />
      </div>

      {recipes.length === 0 ? (
        <EmptyState icon={Hammer} title="Belum ada resep crafting" />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {recipes.map((recipe) => (
            <article
              key={recipe.id}
              className="flex flex-col rounded-xl border border-border/70 bg-background/30 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ItemThumb
                    imagePath={recipe.output_image}
                    size="md"
                    className="size-11"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {recipe.name}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      Hasil {formatNumber(recipe.output_quantity)}{" "}
                      {ITEM_UNIT_LABELS[recipe.output_unit]}{" "}
                      {recipe.output_item_name}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className={`text-[9px] ${
                      recipe.is_active
                        ? "border-status-approved/35 bg-status-approved/10 text-status-approved"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {recipe.is_active ? "Aktif" : "Nonaktif"}
                  </Badge>
                  <CraftingRecipeDialog
                    items={items}
                    recipe={recipe}
                    trigger={
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-gold"
                        aria-label={`Ubah resep ${recipe.name}`}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    }
                  />
                </div>
              </div>

              {recipe.description ? (
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                  {recipe.description}
                </p>
              ) : null}

              <div className="mt-3 space-y-1 rounded-lg border border-border/60 bg-card/50 px-3 py-2">
                <p className="text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                  Bahan per craft
                </p>
                {recipe.ingredients.map((ingredient) => (
                  <div
                    key={ingredient.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ItemThumb
                        imagePath={ingredient.image_path}
                        categoryName={ingredient.category_name}
                        size="sm"
                        className="size-5"
                      />
                      <span className="truncate text-foreground">
                        {ingredient.item_name}
                      </span>
                    </span>
                    <span className="tnum shrink-0 text-muted-foreground">
                      {formatNumber(ingredient.quantity)}{" "}
                      {ITEM_UNIT_LABELS[ingredient.unit]}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
