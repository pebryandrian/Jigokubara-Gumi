"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { saveItemAction } from "@/app/(dashboard)/kelola/actions";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  type Category,
  type CurrencyKind,
  type ItemStock,
  type ItemUnit,
} from "@/types";

interface ItemFormDialogProps {
  categories: Category[];
  item?: ItemStock;
  trigger: ReactNode;
}

const UNIT_OPTIONS: ItemUnit[] = ["pcs", "paket", "clip"];
const CURRENCY_OPTIONS: CurrencyKind[] = ["bersih", "kotor"];

export function ItemFormDialog({ categories, item, trigger }: ItemFormDialogProps) {
  /** Harga paket withdraw selalu turunan harga komponen (migrasi 0039). */
  const isWithdrawBundle = item?.bundle_kind === "withdraw";

  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [name, setName] = useState(item?.name ?? "");
  const [categoryId, setCategoryId] = useState(
    item?.category_id ?? categories[0]?.id ?? ""
  );
  const [subcategory, setSubcategory] = useState(item?.subcategory ?? "");
  const [unit, setUnit] = useState<ItemUnit>(item?.unit ?? "pcs");
  const [packContents, setPackContents] = useState(item?.pack_contents ?? "");
  const [sellPrice, setSellPrice] = useState(
    item?.sell_price === null || item?.sell_price === undefined
      ? ""
      : String(item.sell_price)
  );
  const [sellPriceKotor, setSellPriceKotor] = useState(
    item?.sell_price_kotor === null || item?.sell_price_kotor === undefined
      ? ""
      : String(item.sell_price_kotor)
  );
  const [depositPrice, setDepositPrice] = useState(
    item?.deposit_price === null || item?.deposit_price === undefined
      ? ""
      : String(item.deposit_price)
  );
  const [currency, setCurrency] = useState<CurrencyKind>(
    item?.currency ?? "bersih"
  );
  const [minStock, setMinStock] = useState(String(item?.min_stock ?? 0));
  const [description, setDescription] = useState(item?.description ?? "");
  const [requiresDeposit, setRequiresDeposit] = useState(
    item?.requires_deposit ?? false
  );
  const [isSellable, setIsSellable] = useState(item?.is_sellable ?? true);
  const [isActive, setIsActive] = useState(item?.is_active ?? true);
  const [sortOrder, setSortOrder] = useState(String(item?.sort_order ?? 0));

  function reset() {
    setError(null);
    setName(item?.name ?? "");
    setCategoryId(item?.category_id ?? categories[0]?.id ?? "");
    setSubcategory(item?.subcategory ?? "");
    setUnit(item?.unit ?? "pcs");
    setPackContents(item?.pack_contents ?? "");
    setSellPrice(
      item?.sell_price === null || item?.sell_price === undefined
        ? ""
        : String(item.sell_price)
    );
    setSellPriceKotor(
      item?.sell_price_kotor === null || item?.sell_price_kotor === undefined
        ? ""
        : String(item.sell_price_kotor)
    );
    setDepositPrice(
      item?.deposit_price === null || item?.deposit_price === undefined
        ? ""
        : String(item.deposit_price)
    );
    setCurrency(item?.currency ?? "bersih");
    setMinStock(String(item?.min_stock ?? 0));
    setDescription(item?.description ?? "");
    setRequiresDeposit(item?.requires_deposit ?? false);
    setIsSellable(item?.is_sellable ?? true);
    setIsActive(item?.is_active ?? true);
    setSortOrder(String(item?.sort_order ?? 0));
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) reset();
    else setError(null);
  }

  function handleSubmit() {
    setError(null);

    if (name.trim().length < 2) {
      setError("Nama barang minimal 2 karakter.");
      return;
    }
    if (!categoryId) {
      setError("Pilih kategori terlebih dahulu.");
      return;
    }

    startTransition(async () => {
      const result = await saveItemAction({
        id: item?.id ?? null,
        category_id: categoryId,
        name: name.trim(),
        subcategory: subcategory.trim() || undefined,
        unit,
        pack_contents: packContents.trim() || undefined,
        sell_price: sellPrice.trim() === "" ? null : sellPrice.trim(),
        sell_price_kotor:
          sellPriceKotor.trim() === "" ? null : sellPriceKotor.trim(),
        deposit_price: depositPrice.trim() === "" ? null : depositPrice.trim(),
        currency,
        min_stock: Number(minStock) || 0,
        description: description.trim() || undefined,
        requires_deposit: requiresDeposit,
        is_sellable: isSellable,
        is_active: isActive,
        sort_order: Number(sortOrder) || 0,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Barang disimpan.");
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
            <PackagePlus className="size-4 text-gold" />
            {item ? "Ubah barang" : "Tambah barang"}
          </DialogTitle>
          <DialogDescription>
            {item
              ? "Perubahan harga tidak mengubah withdraw atau setoran lama karena harga disimpan sebagai snapshot."
              : "Barang baru mulai dengan stok 0. Catat stok awal lewat menu Restock setelah disimpan."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="item-name">Nama barang</Label>
            <Input
              id="item-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Bulu Ayam"
              maxLength={80}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-category">Kategori</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger id="item-category" className="w-full">
                <SelectValue placeholder="Pilih kategori" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-subcategory">Sub-kategori</Label>
            <Input
              id="item-subcategory"
              value={subcategory}
              onChange={(event) => setSubcategory(event.target.value)}
              placeholder="Contoh: Amunisi"
              maxLength={60}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-unit">Satuan harga</Label>
            <Select
              value={unit}
              onValueChange={(value) => setUnit(value as ItemUnit)}
            >
              <SelectTrigger id="item-unit" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {UNIT_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {ITEM_UNIT_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Stok selalu dihitung dalam <strong>Pcs</strong>. Satuan ini hanya
              menentukan harga, mis. Paket dengan isi 100 pcs.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-pack">Isi / komposisi</Label>
            <Input
              id="item-pack"
              value={packContents}
              onChange={(event) => setPackContents(event.target.value)}
              placeholder="Contoh: 100 Pcs"
              maxLength={120}
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Tulis &quot;100 Pcs&quot; agar stok brankas dihitung per pcs
              (1 paket = 100 pcs). Kosongkan bila 1 satuan = 1 pcs.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-sell">Harga jual Uang Putih</Label>
            <Input
              id="item-sell"
              inputMode="numeric"
              value={sellPrice}
              onChange={(event) => setSellPrice(event.target.value)}
              placeholder="Kosongkan bila belum ditentukan"
              disabled={isWithdrawBundle}
            />
            <p className="text-xs text-muted-foreground">
              {isWithdrawBundle
                ? "Harga paket withdraw dihitung otomatis dari harga komponennya. Ubah harga komponen, bukan paketnya."
                : "Dipakai saat withdraw dibayar dengan Uang Putih."}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-sell-kotor">Harga jual Uang Merah</Label>
            <Input
              id="item-sell-kotor"
              inputMode="numeric"
              value={sellPriceKotor}
              onChange={(event) => setSellPriceKotor(event.target.value)}
              placeholder="Kosongkan bila tidak dijual dengan Uang Merah"
              disabled={isWithdrawBundle}
            />
            <p className="text-xs text-muted-foreground">
              {isWithdrawBundle
                ? "Ikut dihitung ulang otomatis dari harga Uang Merah komponen."
                : "Isi bila barang ini juga bisa dibeli dengan Uang Merah."}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-deposit">Harga deposit</Label>
            <Input
              id="item-deposit"
              inputMode="numeric"
              value={depositPrice}
              onChange={(event) => setDepositPrice(event.target.value)}
              placeholder="Kosongkan bila belum ditentukan"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-currency">Jenis uang</Label>
            <Select
              value={currency}
              onValueChange={(value) => setCurrency(value as CurrencyKind)}
            >
              <SelectTrigger id="item-currency" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCY_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {CURRENCY_LABELS[option]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-min-stock">Ambang stok menipis (Pcs)</Label>
            <Input
              id="item-min-stock"
              inputMode="numeric"
              value={minStock}
              onChange={(event) => setMinStock(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="item-sort">Urutan tampil</Label>
            <Input
              id="item-sort"
              inputMode="numeric"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="item-description">Deskripsi</Label>
            <Textarea
              id="item-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Catatan singkat tentang barang ini (opsional)."
              maxLength={500}
              rows={2}
            />
          </div>

          <div className="flex flex-col gap-2 sm:col-span-2">
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={requiresDeposit}
                onChange={(event) => setRequiresDeposit(event.target.checked)}
                className="size-4 accent-gold"
              />
              Barang wajib setor
            </label>
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={isSellable}
                onChange={(event) => setIsSellable(event.target.checked)}
                className="mt-0.5 size-4 accent-gold"
              />
              <span>
                Dapat dijual / di-withdraw dari brankas
                <span className="block text-xs text-muted-foreground">
                  Matikan untuk barang khusus deposit seperti Disnaker dan Barang
                  Haram. Barang non-jual tidak bisa di-withdraw lewat
                  Deposit/Withdraw.
                </span>
              </span>
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
                className="size-4 accent-gold"
              />
              Tampilkan di katalog (aktif)
            </label>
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
              <PackagePlus className="size-4" />
            )}
            {item ? "Simpan perubahan" : "Tambah barang"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
