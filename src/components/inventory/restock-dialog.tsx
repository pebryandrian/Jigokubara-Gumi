"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownUp, Loader2, PackagePlus } from "lucide-react";
import { toast } from "sonner";
import { recordStockMovementAction } from "@/app/(dashboard)/kelola/actions";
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
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { formatNumber } from "@/lib/utils";
import type { ItemUnit } from "@/types";

interface RestockDialogProps {
  item: {
    id: string;
    name: string;
    unit: ItemUnit;
    physical_stock: number;
  };
  trigger: ReactNode;
}

type Mode = "restock" | "koreksi";

export function RestockDialog({ item, trigger }: RestockDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("restock");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsedQuantity = Number(quantity);
  const preview =
    Number.isFinite(parsedQuantity) && quantity.trim() !== ""
      ? item.physical_stock + parsedQuantity
      : item.physical_stock;

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setQuantity("");
      setNote("");
      setMode("restock");
    }
  }

  function handleSubmit() {
    setError(null);

    if (quantity.trim() === "" || !Number.isFinite(parsedQuantity) || parsedQuantity === 0) {
      setError("Jumlah harus diisi dan tidak boleh nol.");
      return;
    }
    if (mode === "restock" && parsedQuantity < 0) {
      setError("Restock harus bernilai positif. Gunakan koreksi untuk mengurangi stok.");
      return;
    }
    if (mode === "koreksi" && note.trim().length < 5) {
      setError("Koreksi stok wajib menyertakan alasan minimal 5 karakter.");
      return;
    }
    if (preview < 0) {
      setError("Stok akhir tidak boleh negatif.");
      return;
    }

    startTransition(async () => {
      const result = await recordStockMovementAction({
        item_id: item.id,
        movement_type: mode,
        quantity: parsedQuantity,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pergerakan stok tercatat.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowDownUp className="size-4 text-gold" />
            Catat pergerakan stok
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{item.name}</span> —
            stok saat ini{" "}
            <span className="tnum font-medium text-foreground">
              {formatNumber(item.physical_stock)} {STOCK_UNIT_LABEL}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={mode === "restock" ? "default" : "outline"}
            onClick={() => setMode("restock")}
            className={
              mode === "restock"
                ? "h-8 flex-1 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                : "h-8 flex-1"
            }
          >
            Restock
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "koreksi" ? "default" : "outline"}
            onClick={() => setMode("koreksi")}
            className="h-8 flex-1"
          >
            Koreksi
          </Button>
        </div>

        <div className="space-y-2">
          <Label htmlFor="stock-quantity">
            {mode === "restock" ? "Jumlah masuk" : "Perubahan stok"}
          </Label>
          <Input
            id="stock-quantity"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            placeholder={mode === "restock" ? "Contoh: 50" : "Contoh: -5"}
          />
          <p className="text-[11px] text-muted-foreground">
            {mode === "restock"
              ? "Masukkan jumlah barang yang benar-benar diterima di brankas game."
              : "Gunakan angka negatif untuk mengurangi, positif untuk menambah."}
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="stock-note">
            Catatan{mode === "koreksi" ? " (wajib)" : " (opsional)"}
          </Label>
          <Textarea
            id="stock-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={
              mode === "restock"
                ? "Contoh: Restock dari hasil Disnaker."
                : "Contoh: Barang rusak saat dipindahkan."
            }
            maxLength={300}
            rows={3}
          />
        </div>

        <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Stok setelah dicatat</span>
          <span className="tnum font-semibold text-foreground">
            {formatNumber(preview)} {STOCK_UNIT_LABEL}
          </span>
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
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
