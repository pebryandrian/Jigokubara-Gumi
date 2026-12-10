"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cancelOrderAction } from "@/app/(dashboard)/order/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function CancelOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleCancel() {
    setError(null);

    startTransition(async () => {
      const result = await cancelOrderAction({ order_id: orderId });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan ambil dibatalkan.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-7 gap-1 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-status-rejected"
      >
        <X className="size-3.5" />
        Batalkan
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (isPending) return;
          setOpen(next);
          if (!next) setError(null);
        }}
      >
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Batalkan permintaan ambil</DialogTitle>
            <DialogDescription>
              Stok yang dicadangkan akan dilepas kembali ke brankas. Tindakan ini
              tercatat di audit log dan tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={isPending}
            >
              Kembali
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleCancel}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <X className="size-4" />
              )}
              Batalkan permintaan ambil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
