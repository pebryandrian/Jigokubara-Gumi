"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, ShieldX, X } from "lucide-react";
import { toast } from "sonner";
import { decideBusinessDealAction } from "@/app/(dashboard)/bisnis/actions";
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

interface BusinessReviewActionsProps {
  dealId: string;
  status: string;
  requesterName: string;
  partnerName: string;
  isSelf: boolean;
  outCount: number;
  inCount: number;
}

type Mode = "approve" | "reject" | null;

export function BusinessReviewActions({
  dealId,
  status,
  requesterName,
  partnerName,
  isSelf,
  outCount,
  inCount,
}: BusinessReviewActionsProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canDecide = status === "menunggu" && !isSelf;

  function close() {
    if (isPending) return;
    setMode(null);
    setError(null);
    setReason("");
  }

  function handleApprove() {
    setError(null);

    startTransition(async () => {
      const result = await decideBusinessDealAction({
        deal_id: dealId,
        approve: true,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Transaksi bisnis disetujui.");
      close();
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
      const result = await decideBusinessDealAction({
        deal_id: dealId,
        approve: false,
        reason: reason.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Transaksi bisnis ditolak.");
      close();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        onClick={() => setMode("approve")}
        disabled={!canDecide}
        className="h-8 gap-1.5 bg-status-approved/15 text-xs text-status-approved hover:bg-status-approved/25 disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
      >
        <Check className="size-4" />
        ACC
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setMode("reject")}
        disabled={!canDecide}
        className="h-8 gap-1.5 border-destructive/35 text-xs text-destructive hover:bg-destructive/10"
      >
        <X className="size-4" />
        Tolak
      </Button>

      <Dialog open={mode === "approve"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Setujui transaksi bisnis</DialogTitle>
            <DialogDescription>
              Transaksi dengan{" "}
              <span className="font-medium text-foreground">{partnerName}</span>{" "}
              dari{" "}
              <span className="font-medium text-foreground">
                {requesterName}
              </span>{" "}
              akan diproses. Stok keluar dipotong dan stok masuk ditambahkan.
            </DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-gold/20 bg-gold/5 px-3 py-2 text-xs text-muted-foreground">
            {outCount} jenis barang keluar · {inCount} jenis barang masuk.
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
              onClick={handleApprove}
              disabled={isPending}
              className="gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              Setujui
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "reject"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-destructive/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak transaksi bisnis</DialogTitle>
            <DialogDescription>
              Transaksi dengan{" "}
              <span className="font-medium text-foreground">{partnerName}</span>{" "}
              akan ditolak dan cadangan stoknya dilepas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <Label htmlFor={`reject-business-${dealId}`} className="text-xs">
              Alasan penolakan
            </Label>
            <Textarea
              id={`reject-business-${dealId}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contoh: jumlah barang tidak sesuai kesepakatan."
              maxLength={500}
              rows={3}
              className="text-sm"
            />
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
              onClick={close}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleReject}
              disabled={isPending}
              className="gap-1.5 bg-destructive/15 text-destructive hover:bg-destructive/25"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ShieldX className="size-4" />
              )}
              Tolak
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
