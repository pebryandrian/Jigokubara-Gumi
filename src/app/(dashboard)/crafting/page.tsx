import type { Metadata } from "next";
import Link from "next/link";
import {
  ClipboardCheck,
  Hammer,
  History,
  NotebookPen,
  Package,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listCatalog } from "@/services/inventory";
import {
  listCraftingRecipes,
  listMyCraftingRequests,
} from "@/services/crafting";
import { PageHeader } from "@/components/layout/page-header";
import { CraftingForm } from "@/components/crafting/crafting-form";
import { CraftingHistory } from "@/components/crafting/crafting-history";
import { CraftingRecipeManager } from "@/components/crafting/crafting-recipe-manager";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Clock3 } from "lucide-react";

export const metadata: Metadata = { title: "Crafting" };

type Tab = "craft" | "riwayat" | "resep";

const TABS: { value: Tab; label: string; icon: typeof Hammer }[] = [
  { value: "craft", label: "Lapor", icon: Hammer },
  { value: "riwayat", label: "Riwayat", icon: History },
  { value: "resep", label: "Resep", icon: NotebookPen },
];

interface CraftingPageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function CraftingPage({
  searchParams,
}: CraftingPageProps) {
  const current = await requireActiveMember();
  const params = await searchParams;

  const canManage =
    current.isOyabun || current.permissions.includes("catalog.manage");
  const canReview =
    current.isOyabun || current.permissions.includes("orders.review");

  const requested = params.tab ?? "";
  const tab: Tab = TABS.some((item) => item.value === requested)
    ? (requested as Tab)
    : "craft";
  const activeTab: Tab = tab === "resep" && !canManage ? "craft" : tab;

  const [recipes, myRequests, catalog] = await Promise.all([
    listCraftingRecipes({ includeInactive: canManage }),
    listMyCraftingRequests({ limit: 50 }),
    canManage
      ? listCatalog({ sort: "nama", perPage: 500, includeInactive: true })
      : Promise.resolve({
          items: [],
          total: 0,
          page: 1,
          perPage: 0,
          totalPages: 1,
          error: undefined,
        }),
  ]);

  const activeRecipes = recipes.items.filter((recipe) => recipe.is_active);
  const pendingCount = myRequests.items.filter(
    (request) => request.status === "menunggu"
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brankas Barang"
        title="Crafting"
        description="Laporkan hasil crafting agar stok brankas menyesuaikan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-[11px] text-status-pending"
              >
                <Clock3 className="size-3" />
                {pendingCount} menunggu verifikasi
              </Badge>
            ) : null}
            {canReview ? (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-[11px]"
              >
                <Link href="/persetujuan?tab=crafting">
                  <ClipboardCheck className="size-3.5 text-gold" />
                  Tinjau Crafting
                </Link>
              </Button>
            ) : null}
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-[11px]"
            >
              <Link href="/brankas">
                <Package className="size-3.5 text-gold" />
                Lihat Brankas
              </Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {TABS.map((item) => {
          if (item.value === "resep" && !canManage) return null;

          return (
            <Link
              key={item.value}
              href={
                item.value === "craft"
                  ? "/crafting"
                  : `/crafting?tab=${item.value}`
              }
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
                activeTab === item.value
                  ? "border-gold text-gold"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <item.icon className="size-3.5" />
              {item.label}
              {item.value === "riwayat" && myRequests.items.length > 0 ? (
                <span className="tnum rounded-full border border-border/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {myRequests.items.length}
                </span>
              ) : null}
              {item.value === "resep" ? (
                <span className="tnum rounded-full border border-border/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {recipes.items.length}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {activeTab === "craft" ? (
        recipes.error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            {recipes.error}
          </div>
        ) : (
          <CraftingForm recipes={activeRecipes} />
        )
      ) : null}

      {activeTab === "riwayat" ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            {myRequests.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {myRequests.error}
              </div>
            ) : (
              <CraftingHistory requests={myRequests.items} />
            )}
          </CardContent>
        </Card>
      ) : null}

      {activeTab === "resep" && canManage ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            {recipes.error || catalog.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {recipes.error ?? catalog.error}
              </div>
            ) : (
              <CraftingRecipeManager
                recipes={recipes.items}
                items={catalog.items.filter((item) => !item.is_bundle)}
              />
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
