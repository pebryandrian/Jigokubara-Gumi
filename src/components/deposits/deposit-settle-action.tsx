"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { settleDepositsAction } from "@/app/(dashboard)/deposits/actions";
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

interface DepositSettleActionProps {
  depositIds: string[];
  memberName: string;
  totalValue: number;
  isSelf: boolean;
}

/**
 * Menandai nilai setoran yang sudah diverifikasi sebagai lunas tanpa lewat
 * Payroll — dipakai bila uangnya dibayar tunai saat serah terima.
 */
export function DepositSettleAction({
  depositIds,
  memberName,
  totalValue,
  isSelf,
}: DepositSettleActionProps) {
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
      const result = await settleDepositsAction({ deposit_ids: depositIds });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Setoran ditandai lunas.");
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
        disabled={isSelf}
        title={
          isSelf
            ? "Pembayaran setoran sendiri tidak dapat ditandai"
            : "Tandai nilai setoran sudah dibayar"
        }
        className="h-7 gap-1 border-status-pending/35 text-[11px] text-status-pending hover:border-status-pending/55 hover:text-status-pending"
      >
        <Wallet className="size-3.5" />
        Tandai lunas
      </Button>

      <Dialog open={open} onOpenChange={(value) => !value && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai setoran lunas</DialogTitle>
            <DialogDescription>
              Nilai setoran dari{" "}
              <span className="font-medium text-foreground">{memberName}</span>{" "}
              sebesar{" "}
              <Money
                value={totalValue}
                className="font-medium text-foreground"
              />{" "}
              akan dicatat sudah dibayar.
            </DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-gold/20 bg-gold/5 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
            Gunakan bila uangnya sudah diserahkan langsung. Setoran ini tidak
            lagi muncul di antrean Pendapatan (Payroll) dan tidak dapat
            dikembalikan menjadi hutang. Tindakan tercatat di audit log.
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
