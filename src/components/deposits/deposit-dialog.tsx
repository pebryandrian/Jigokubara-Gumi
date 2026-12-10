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
  item: {
    id: string;
    name: string;
    unit: ItemUnit;
    deposit_price: number | null;
  };
  target?: {
    target_quantity: number;
    remaining: number;
  } | null;
  /**
   * Konteks pemakaian: "deposit" di halaman Deposit/Withdraw,
   * "setoran" di halaman Setoran Wajib. Istilah menyesuaikan konteks.
   */
  mode?: "deposit" | "setoran";
  trigger: ReactNode;
}

const LABELS = {
  deposit: {
    title: "Deposit ke brankas",
    priceLabel: "Harga deposit",
    valueLabel: "Nilai deposit",
    submit: "Kirim deposit",
    note: "memverifikasi deposit ini",
    success: "Deposit dikirim.",
  },
  setoran: {
    title: "Lapor setoran",
    priceLabel: "Harga setor",
    valueLabel: "Nilai setoran",
    submit: "Kirim setoran",
    note: "memverifikasi setoran ini",
    success: "Setoran dikirim.",
  },
} as const;

export function DepositDialog({
  item,
  target,
  mode = "deposit",
  trigger,
}: DepositDialogProps) {
  const labels = LABELS[mode];
  const router = useRouter();
  const initialQuantity = String(
    target ? Math.max(1, target.remaining || 1) : 1
  );
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [note, setNote] = useState("");
  const [payment, setPayment] = useState<"lunas" | "hutang">("hutang");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsed = Number(quantity);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const value =
    valid && item.deposit_price !== null ? item.deposit_price * parsed : null;

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setNote("");
      setPayment("hutang");
      setQuantity(initialQuantity);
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
        item_id: item.id,
        quantity: parsed,
        note: note.trim() || undefined,
        payment_status: payment,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? labels.success);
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
            {labels.title}
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{item.name}</span>
            {target
              ? ` — target ${target.target_quantity} ${ITEM_UNIT_LABELS[item.unit]} per periode.`
              : ` — dicatat per ${ITEM_UNIT_LABELS[item.unit]}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="deposit-quantity">Jumlah deposit</Label>
          <Input
            id="deposit-quantity"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Stok brankas dan pendapatanmu baru bertambah setelah Waka{" "}
            {labels.note}.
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

        <div className="space-y-1.5">
          <Label>Pembayaran nilai</Label>
          <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
            <button
              type="button"
              onClick={() => setPayment("lunas")}
              aria-pressed={payment === "lunas"}
              className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                payment === "lunas"
                  ? "bg-status-approved/20 text-status-approved"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Lunas
            </button>
            <button
              type="button"
              onClick={() => setPayment("hutang")}
              aria-pressed={payment === "hutang"}
              className={`flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                payment === "hutang"
                  ? "bg-status-pending/20 text-status-pending"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Hutang
            </button>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            {payment === "hutang"
              ? "Nilai setoran belum dibayar. Masuk antrean Pendapatan (Payroll)."
              : "Uangnya sudah kamu terima saat serah terima, jadi tidak masuk antrean Pendapatan."}
          </p>
        </div>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">
              {labels.priceLabel} / {ITEM_UNIT_LABELS[item.unit].toLowerCase()}
            </span>
            <Money
              value={item.deposit_price}
              className="text-xs font-medium text-foreground"
              mutedClassName="text-[11px]"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{labels.valueLabel}</span>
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
            disabled={isPending || item.deposit_price === null}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <HandCoins className="size-4" />
            )}
            {labels.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
