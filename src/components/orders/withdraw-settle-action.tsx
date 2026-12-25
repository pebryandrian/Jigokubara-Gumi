"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { settleOrderPaymentAction } from "@/app/(dashboard)/order/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Money } from "@/components/ui/money";

interface WithdrawSettleActionProps {
  orderId: string;
  requesterName: string;
  /** Sisa hutang yang akan dilunasi (bukan total order bila sudah dipotong sebagian). */
  amount: number;
  /** Bagian yang sudah dipotong sebelumnya, untuk keterangan tambahan. */
  paidAmount?: number;
}

/**
 * Tombol pelunasan hutang withdraw.
 *
 * Dipakai Ringkasan Keuangan agar Waka/Oyabun dapat menandai satu order
 * hutang lunas tanpa membuka antrean persetujuan.
 */
export function WithdrawSettleAction({
  orderId,
  requesterName,
  amount,
  paidAmount = 0,
}: WithdrawSettleActionProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    if (isPending) return;
    setOpen(false);
    setError(null);
  }

  function handleSettle() {
    setError(null);

    startTransition(async () => {
      const result = await settleOrderPaymentAction({ order_id: orderId });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pembayaran ditandai lunas.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 gap-1.5 border-status-pending/35 text-xs font-medium text-status-pending hover:border-status-pending/55 hover:text-status-pending"
      >
        <Wallet className="size-4" />
        Tandai lunas
      </Button>

      <Dialog open={open} onOpenChange={(value) => !value && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {paidAmount > 0
                ? "Tandai sisa hutang withdraw lunas"
                : "Tandai hutang withdraw lunas"}
            </DialogTitle>
            <DialogDescription>
              {paidAmount > 0 ? "Sisa hutang " : "Hutang "}
              <span className="font-medium text-foreground">
                {requesterName}
              </span>{" "}
              sebesar{" "}
              <Money value={amount} className="font-medium text-foreground" />{" "}
              akan dicatat sudah dibayar.
            </DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-gold/20 bg-gold/5 px-3 py-2 text-xs text-muted-foreground">
            {paidAmount > 0 ? (
              <>
                Sebagian sudah dipotong lewat payroll sebesar{" "}
                <Money value={paidAmount} className="font-medium text-foreground" />
                .{" "}
              </>
            ) : null}
            Status pembayaran order berubah menjadi lunas dan tidak dapat
            dikembalikan menjadi hutang.
          </p>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleSettle}
              disabled={isPending}
              className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Wallet className="size-4" />
              )}
              Tandai lunas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
