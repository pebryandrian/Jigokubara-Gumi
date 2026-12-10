"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  cancelWithdrawalAction,
  decideWithdrawalAction,
} from "@/app/(dashboard)/treasury/actions";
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

interface WithdrawalActionsProps {
  transactionId: string;
  amount: number;
  accountName: string;
  canDecide: boolean;
  isOwner: boolean;
}

type Mode = "approve" | "reject" | null;

const formatter = new Intl.NumberFormat("id-ID");

export function WithdrawalActions({
  transactionId,
  amount,
  accountName,
  canDecide,
  isOwner,
}: WithdrawalActionsProps) {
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
      const result = await decideWithdrawalAction({
        transaction_id: transactionId,
        approve: true,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Penarikan disetujui.");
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
      const result = await decideWithdrawalAction({
        transaction_id: transactionId,
        approve: false,
        reason: reason.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Penarikan ditolak.");
      setMode(null);
      router.refresh();
    });
  }

  function handleCancel() {
    setError(null);

    startTransition(async () => {
      const result = await cancelWithdrawalAction({
        transaction_id: transactionId,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pengajuan dibatalkan.");
      router.refresh();
    });
  }

  if (!canDecide) {
    if (!isOwner) {
      return (
        <span className="text-[11px] text-muted-foreground">
          Menunggu Oyabun
        </span>
      );
    }

    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={handleCancel}
        disabled={isPending}
        className="h-7 gap-1 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-status-rejected"
      >
        {isPending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <X className="size-3.5" />
        )}
        Batalkan
      </Button>
    );
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          onClick={() => setMode("approve")}
          className="h-7 gap-1 bg-status-approved/15 text-[11px] text-status-approved hover:bg-status-approved/25"
        >
          <Check className="size-3.5" />
          Setujui
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setMode("reject")}
          className="h-7 gap-1 text-[11px] text-status-rejected hover:bg-destructive/10 hover:text-status-rejected"
        >
          <X className="size-3.5" />
          Tolak
        </Button>
      </div>

      <Dialog open={mode === "approve"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Setujui penarikan</DialogTitle>
            <DialogDescription>
              Saldo {accountName} akan berkurang sebesar{" "}
              <span className="tnum font-medium text-foreground">
                {formatter.format(amount)}
              </span>{" "}
              tepat satu kali setelah disetujui.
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
              Setujui penarikan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "reject"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak penarikan</DialogTitle>
            <DialogDescription>
              Saldo tidak berubah. Alasan terlihat oleh pengaju.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor={`reject-withdrawal-${transactionId}`}>
              Alasan penolakan
            </Label>
            <Textarea
              id={`reject-withdrawal-${transactionId}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contoh: Dana dialokasikan untuk setoran wajib."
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
              Tolak penarikan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
