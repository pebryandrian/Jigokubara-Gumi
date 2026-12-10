"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { HandCoins, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { submitDepositAction } from "@/app/(dashboard)/deposits/actions";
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
import { ITEM_UNIT_LABELS, type ItemUnit } from "@/types";

interface DepositDialogProps {
  rule: {
    item_id: string;
    item_name: string;
    unit: ItemUnit;
    target_quantity: number;
    deposit_price: number | null;
    remaining: number;
  };
  trigger: ReactNode;
}

export function DepositDialog({ rule, trigger }: DepositDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(
    String(Math.max(1, rule.remaining || 1))
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsed = Number(quantity);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const value =
    valid && rule.deposit_price !== null ? rule.deposit_price * parsed : null;

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setNote("");
      setQuantity(String(Math.max(1, rule.remaining || 1)));
    }
  }

  function handleSubmit() {
    setError(null);

    if (!valid) {
      setError("Jumlah harus bilangan bulat minimal 1.");
      return;
    }

    startTransition(async () => {
      const result = await submitDepositAction({
        item_id: rule.item_id,
        quantity: parsed,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Setoran dikirim.");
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
            <HandCoins className="size-4 text-gold" />
            Lapor setoran
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{rule.item_name}</span>{" "}
            — target {rule.target_quantity} {ITEM_UNIT_LABELS[rule.unit]} per
            periode.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="deposit-quantity">Jumlah diserahkan</Label>
          <Input
            id="deposit-quantity"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Stok brankas dan pendapatanmu baru bertambah setelah Waka
            memverifikasi setoran ini.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="deposit-note">Catatan (opsional)</Label>
          <Textarea
            id="deposit-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Diserahkan ke brankas markas."
            maxLength={300}
            rows={2}
          />
        </div>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Harga setor</span>
            <Money
              value={rule.deposit_price}
              className="text-xs font-medium text-foreground"
              mutedClassName="text-[11px]"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Nilai setoran</span>
            <Money
              value={value}
              className="text-sm font-semibold text-gold"
              mutedClassName="text-[11px]"
            />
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
            disabled={isPending || rule.deposit_price === null}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <HandCoins className="size-4" />
            )}
            Kirim setoran
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
