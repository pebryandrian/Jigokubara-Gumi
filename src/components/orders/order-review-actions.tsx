"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CheckCheck, Loader2, ShieldX, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import {
  completeOrderAction,
  decideOrderAction,
  settleOrderPaymentAction,
} from "@/app/(dashboard)/order/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OrderPaymentStatus } from "@/types";

interface OrderReviewActionsProps {
  orderId: string;
  status: string;
  paymentStatus: OrderPaymentStatus;
  requesterName: string;
  isSelf: boolean;
}

type Mode = "approve" | "reject" | null;

export function OrderReviewActions({
  orderId,
  status,
  paymentStatus,
  requesterName,
  isSelf,
}: OrderReviewActionsProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    if (isPending) return;
    setMode(null);
    setError(null);
    setReason("");
  }

  function handleApprove() {
    setError(null);

    startTransition(async () => {
      const result = await decideOrderAction({ order_id: orderId, approve: true });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan withdraw disetujui.");
      setMode(null);
      router.refresh();
    });
  }

  function handleReject() {
    setError(null);

    if (reason.trim().length < 5) {
      setError("Alasan penolakan wajib diisi minimal 5 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await decideOrderAction({
        order_id: orderId,
        approve: false,
        reason: reason.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan withdraw ditolak.");
      setMode(null);
      router.refresh();
    });
  }

  function handleComplete() {
    setError(null);

    startTransition(async () => {
      const result = await completeOrderAction({ order_id: orderId });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Withdraw selesai.");
      router.refresh();
    });
  }

  function handleSettle() {
    setError(null);

    startTransition(async () => {
      const result = await settleOrderPaymentAction({ order_id: orderId });

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(result.message ?? "Pembayaran ditandai lunas.");
      router.refresh();
    });
  }

  const settleButton =
    paymentStatus === "hutang" ? (
      <Button
        type="button"
        size="sm"
        onClick={handleSettle}
        disabled={isPending}
        className="h-7 gap-1 bg-status-pending/15 text-[11px] text-status-pending hover:bg-status-pending/25"
      >
        {isPending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Wallet className="size-3.5" />
        )}
        Tandai lunas
      </Button>
    ) : null;

  if (status === "menunggu") {
    return (
      <>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            onClick={() => setMode("approve")}
            disabled={isSelf}
            title={isSelf ? "Permintaan milik sendiri tidak dapat diproses" : undefined}
            className="h-7 gap-1 bg-status-approved/15 text-[11px] text-status-approved hover:bg-status-approved/25"
          >
            <Check className="size-3.5" />
            ACC
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode("reject")}
            disabled={isSelf}
            title={isSelf ? "Permintaan milik sendiri tidak dapat diproses" : undefined}
            className="h-7 gap-1 text-[11px] text-status-rejected hover:bg-destructive/10 hover:text-status-rejected"
          >
            <X className="size-3.5" />
            Tolak
          </Button>
        </div>

        <Dialog open={mode === "approve"} onOpenChange={(open) => !open && close()}>
          <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Setujui withdraw</DialogTitle>
              <DialogDescription>
                Order dari{" "}
                <span className="font-medium text-foreground">{requesterName}</span>{" "}
                akan disetujui. Stok fisik langsung berkurang sesuai jumlah yang
                diminta.
              </DialogDescription>
            </DialogHeader>

            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={isPending}>
                Batal
              </Button>
              <Button
                type="button"
                onClick={handleApprove}
                disabled={isPending}
                className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
              >
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
                Setujui withdraw
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={mode === "reject"} onOpenChange={(open) => !open && close()}>
          <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShieldX className="size-4 text-status-rejected" />
                Tolak withdraw
              </DialogTitle>
              <DialogDescription>
                Stok cadangan akan dilepas kembali. Alasan terlihat oleh pemohon.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor={`reject-order-${orderId}`}>Alasan penolakan</Label>
              <Textarea
                id={`reject-order-${orderId}`}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Contoh: Stok dialihkan untuk kebutuhan Setoran Wajib."
                maxLength={500}
                rows={3}
              />
              <p className="text-[11px] text-muted-foreground">
                {reason.trim().length}/500 karakter (minimal 5).
              </p>
            </div>

            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={isPending}>
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleReject}
                disabled={isPending}
              >
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <X className="size-4" />
                )}
                Tolak withdraw
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  if (status === "disetujui") {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {settleButton}
        <Button
          type="button"
          size="sm"
          onClick={handleComplete}
          disabled={isPending}
          className="h-7 gap-1 bg-status-completed/15 text-[11px] text-status-completed hover:bg-status-completed/25"
        >
          {isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <CheckCheck className="size-3.5" />
          )}
          Selesai
        </Button>
      </div>
    );
  }

  if (status === "selesai") {
    return settleButton ?? (
      <span className="text-[11px] text-muted-foreground">—</span>
    );
  }

  return <span className="text-[11px] text-muted-foreground">—</span>;
}
