"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, ShieldX, X } from "lucide-react";
import { toast } from "sonner";
import { decideCraftingAction } from "@/app/(dashboard)/crafting/actions";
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

interface CraftingReviewActionsProps {
  requestId: string;
  status: string;
  requesterName: string;
  isSelf: boolean;
  /** Hasil nyata yang dilaporkan; 0 berarti semua percobaan gagal. */
  actualOutput?: number | null;
  expectedOutput?: number;
}

type Mode = "approve" | "reject" | null;

export function CraftingReviewActions({
  requestId,
  status,
  requesterName,
  isSelf,
  actualOutput,
  expectedOutput,
}: CraftingReviewActionsProps) {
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
      const result = await decideCraftingAction({
        request_id: requestId,
        approve: true,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan crafting disetujui.");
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
      const result = await decideCraftingAction({
        request_id: requestId,
        approve: false,
        reason: reason.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan crafting ditolak.");
      setMode(null);
      router.refresh();
    });
  }

  if (status !== "menunggu") {
    return <span className="text-[11px] text-muted-foreground">—</span>;
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          onClick={() => setMode("approve")}
          disabled={isSelf}
          title={
            isSelf
              ? "Permintaan milik sendiri tidak dapat diproses"
              : undefined
          }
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
          title={
            isSelf
              ? "Permintaan milik sendiri tidak dapat diproses"
              : undefined
          }
          className="h-7 gap-1 text-[11px] text-status-rejected hover:bg-destructive/10 hover:text-status-rejected"
        >
          <X className="size-3.5" />
          Tolak
        </Button>
      </div>

      <Dialog open={mode === "approve"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Setujui laporan crafting</DialogTitle>
            <DialogDescription>
              Laporan dari{" "}
              <span className="font-medium text-foreground">
                {requesterName}
              </span>{" "}
              akan diproses. Bahan dipotong dari brankas dan hasil jadi masuk
              stok.
            </DialogDescription>
          </DialogHeader>

          <p className="rounded-md border border-gold/20 bg-gold/5 px-3 py-2 text-xs text-muted-foreground">
            Hasil jadi dilaporkan:{" "}
            <span className="font-medium text-foreground">
              {actualOutput === 0
                ? "semua gagal (0)"
                : (actualOutput ?? expectedOutput ?? 0)}{" "}
              pcs
            </span>
            {expectedOutput !== undefined &&
            actualOutput !== null &&
            actualOutput !== undefined &&
            actualOutput !== expectedOutput ? (
              <>
                {" "}
                · maks {expectedOutput} pcs
              </>
            ) : null}
            . Bahan tetap dipotong seluruhnya.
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
              className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              Setujui crafting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "reject"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldX className="size-4 text-status-rejected" />
              Tolak crafting
            </DialogTitle>
            <DialogDescription>
              Cadangan bahan akan dilepas kembali. Alasan terlihat oleh pemohon.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor={`reject-crafting-${requestId}`}>
              Alasan penolakan
            </Label>
            <Textarea
              id={`reject-crafting-${requestId}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contoh: Bahan dialihkan untuk kebutuhan Setoran Wajib."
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
              variant="destructive"
              onClick={handleReject}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <X className="size-4" />
              )}
              Tolak crafting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
