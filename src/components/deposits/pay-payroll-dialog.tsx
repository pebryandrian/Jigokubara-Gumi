"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { payPayrollAction } from "@/app/(dashboard)/deposits/actions";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Money } from "@/components/ui/money";

interface PayPayrollDialogProps {
  member: {
    user_id: string;
    ic_name: string;
    unpaid_amount: number;
    unpaid_count: number;
  };
  trigger: ReactNode;
}

export function PayPayrollDialog({ member, trigger }: PayPayrollDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setNote("");
    }
  }

  function handleSubmit() {
    setError(null);

    startTransition(async () => {
      const result = await payPayrollAction({
        user_id: member.user_id,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pendapatan ditandai dibayar.");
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
            <Banknote className="size-4 text-gold" />
            Bayar pendapatan
          </DialogTitle>
          <DialogDescription>
            Semua setoran terverifikasi milik{" "}
            <span className="font-medium text-foreground">{member.ic_name}</span>{" "}
            akan ditandai dibayar dan terkunci. Nilainya otomatis dikeluarkan
            dari saldo brankas uang.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Setoran belum dibayar</span>
            <span className="tnum font-medium text-foreground">
              {member.unpaid_count}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">Total dibayarkan</span>
            <Money
              value={member.unpaid_amount}
              className="text-sm font-semibold text-gold"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="payroll-note">Catatan pembayaran (opsional)</Label>
          <Textarea
            id="payroll-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Dibayar tunai di markas."
            maxLength={300}
            rows={2}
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
            onClick={() => handleOpenChange(false)}
            disabled={isPending}
          >
            Batal
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isPending}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Banknote className="size-4" />
            )}
            Tandai dibayar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
