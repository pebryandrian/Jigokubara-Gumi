"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { createOrderAction } from "@/app/(dashboard)/order/actions";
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
import { Money } from "@/components/ui/money";
import {
  CURRENCY_LABELS,
  ITEM_UNIT_LABELS,
  type CurrencyKind,
  type ItemUnit,
} from "@/types";

interface OrderDialogProps {
  item: {
    id: string;
    name: string;
    unit: ItemUnit;
    available_stock: number;
    sell_price: number | null;
    currency: CurrencyKind;
  };
  trigger: ReactNode;
}

export function OrderDialog({ item, trigger }: OrderDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsed = Number(quantity);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const subtotal =
    valid && item.sell_price !== null ? item.sell_price * parsed : null;

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setQuantity("1");
      setNote("");
    }
  }

  function handleSubmit() {
    setError(null);

    if (!valid) {
      setError("Jumlah harus bilangan bulat minimal 1.");
      return;
    }
    if (parsed > item.available_stock) {
      setError(
        `Stok tersedia hanya ${item.available_stock} ${ITEM_UNIT_LABELS[item.unit]}.`
      );
      return;
    }

    startTransition(async () => {
      const result = await createOrderAction({
        items: [{ item_id: item.id, quantity: parsed }],
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Order dikirim.");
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
            <ShoppingBag className="size-4 text-gold" />
            Withdraw dari brankas
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{item.name}</span> —
            tersedia{" "}
            <span className="tnum font-medium text-foreground">
              {item.available_stock} {ITEM_UNIT_LABELS[item.unit]}
            </span>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="order-quantity">Jumlah</Label>
          <Input
            id="order-quantity"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Stok langsung dicadangkan setelah permintaan withdraw dikirim, lalu menunggu
            ACC dari Waka.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="order-note">Catatan (opsional)</Label>
          <Textarea
            id="order-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Withdraw malam ini setelah kerja."
            maxLength={300}
            rows={2}
          />
        </div>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Harga satuan</span>
            <Money
              value={item.sell_price}
              className="text-xs font-medium text-foreground"
              mutedClassName="text-[11px]"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Perkiraan total</span>
            <Money
              value={subtotal}
              className="text-sm font-semibold text-gold"
              mutedClassName="text-[11px]"
            />
          </div>
          {item.sell_price !== null ? (
            <p className="text-[10px] text-muted-foreground">
              Dibayar dengan {CURRENCY_LABELS[item.currency]} di dalam game.
            </p>
          ) : (
            <p className="text-[10px] text-muted-foreground">
              Harga belum ditentukan; Waka akan mengonfirmasi saat ACC.
            </p>
          )}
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
            disabled={isPending || item.available_stock <= 0}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ShoppingBag className="size-4" />
            )}
            Kirim permintaan withdraw
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
