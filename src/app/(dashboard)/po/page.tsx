import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList, PackageOpen, ShoppingBag } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listCatalog } from "@/services/inventory";
import { PageHeader } from "@/components/layout/page-header";
import { PrepareCatalog } from "@/components/orders/prepare-catalog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Withdraw Prepare" };

/** Barang Disnaker dan Barang Haram punya tab sendiri di /order. */
const DISNAKER_CATEGORIES = ["Disnaker", "Barang Haram"];

export default async function PreparePage() {
  await requireActiveMember();

  const catalog = await listCatalog({
    sort: "nama",
    perPage: 200,
    excludeBundles: false,
  });

  const items = catalog.items.filter(
    (item) =>
      item.is_sellable &&
      !DISNAKER_CATEGORIES.includes(item.category_name ?? "")
  );

  const readyCount = items.filter((item) =>
    item.is_bundle
      ? (item.bundle_available ?? 0) > 0
      : item.available_pcs > 0
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brankas Barang"
        title="Withdraw Prepare"
        description="Cari dan ambil amunisi, senjata, serta perlengkapan prepare."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] text-gold"
            >
              <PackageOpen className="size-3" />
              {items.length} barang
            </Badge>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/order">
                <ShoppingBag className="size-3.5 text-gold" />
                Deposit & Barang Disnaker
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 border-gold/35 text-gold hover:border-gold/55"
            >
              <Link href="/po/daftar">
                <ClipboardList className="size-3.5" />
                Daftar PO
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link href="/order?tab=riwayat">Riwayat</Link>
            </Button>
          </div>
        }
      />

      {catalog.error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
          {catalog.error}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="Belum ada barang prepare yang bisa diambil"
          description="Tandai barang bisa dijual dan isi harga jualnya di Kelola Barang."
        />
      ) : (
        <>
          <p className="text-[11px] text-muted-foreground">
            {readyCount} barang siap ambil · stok berkurang saat permintaan
            disetujui.
          </p>
          <PrepareCatalog items={items} />
        </>
      )}
    </div>
  );
}
