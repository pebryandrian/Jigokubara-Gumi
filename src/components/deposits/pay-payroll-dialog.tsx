"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { payPayrollAction } from "@/app/(dashboard)/deposits/actions";
import { offsetTotals } from "@/lib/debt";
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
    unpaid_putih: number;
    unpaid_kotor: number;
    unpaid_count: number;
    debt_putih: number;
    debt_kotor: number;
    debt_count: number;
  };
  trigger: ReactNode;
}

export function PayPayrollDialog({ member, trigger }: PayPayrollDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [offsetDebt, setOffsetDebt] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const debtTotal = member.debt_putih + member.debt_kotor;
  const preview = offsetTotals(
    { putih: member.unpaid_putih, kotor: member.unpaid_kotor },
    { putih: member.debt_putih, kotor: member.debt_kotor }
  );
  const canOffset = preview.total > 0;
  const applied =
    canOffset && offsetDebt
      ? preview
      : { putih: 0, kotor: 0, total: 0 };
  const netPaid = Math.max(member.unpaid_amount - applied.total, 0);
  const remainingDebt = Math.max(debtTotal - applied.total, 0);

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) {
      setError(null);
      setNote("");
      setOffsetDebt(true);
    }
  }

  function handleSubmit() {
    setError(null);

    startTransition(async () => {
      const result = await payPayrollAction({
        user_id: member.user_id,
        note: note.trim() || undefined,
        // Database lama tanpa kolom hutang tidak punya pilihan potong.
        offset_debt: canOffset ? offsetDebt : false,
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
            akan ditandai dibayar dan terkunci. Nilai bruto dicatat keluar dari
            brankas; potongan hutang dicatat sebagai pelunasan.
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
            <span className="text-muted-foreground">Total pendapatan</span>
            <Money
              value={member.unpaid_amount}
              className="text-sm font-semibold text-gold"
            />
          </div>

          {debtTotal > 0 ? (
            <>
              <div className="my-1.5 border-t border-border/60" />
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  Hutang withdraw ({member.debt_count} order)
                </span>
                <Money
                  value={debtTotal}
                  className="text-sm font-semibold text-status-rejected"
                />
              </div>
            </>
          ) : null}

          {applied.total > 0 ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Potongan hutang</span>
                <Money
                  value={-applied.total}
                  className="text-sm font-semibold text-status-pending"
                />
              </div>
              {applied.putih > 0 && applied.kotor > 0 ? (
                <p className="text-muted-foreground">
                  Putih <Money value={applied.putih} /> · Merah{" "}
                  <Money value={applied.kotor} />
                </p>
              ) : null}
            </>
          ) : null}

          <div className="flex items-center justify-between border-t border-border/60 pt-1.5">
            <span className="font-medium text-foreground">Dibayar bersih</span>
            <Money
              value={netPaid}
              className="text-base font-semibold text-status-approved"
            />
          </div>
          {remainingDebt > 0 && applied.total > 0 ? (
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                Sisa hutang setelah potong
              </span>
              <Money
                value={remainingDebt}
                className="text-xs font-medium text-status-rejected"
              />
            </div>
          ) : null}
        </div>

        {canOffset ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-gold/20 bg-gold/5 px-3 py-2.5 text-xs">
            <input
              type="checkbox"
              checked={offsetDebt}
              onChange={(event) => setOffsetDebt(event.target.checked)}
              className="mt-0.5 size-4 accent-[#d4af37]"
            />
            <span>
              <span className="block font-medium text-foreground">
                Potong hutang withdraw
              </span>
              <span className="block leading-relaxed text-muted-foreground">
                Hutang putih dipotong dari pendapatan putih, hutang merah dari
                pendapatan merah. Order terlama dilunasi lebih dulu.
              </span>
            </span>
          </label>
        ) : debtTotal > 0 ? (
          <p className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Hutang belum dapat dipotong karena tidak ada pendapatan dengan mata
            uang yang sama.
          </p>
        ) : null}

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
            {applied.total > 0 ? "Bayar & potong hutang" : "Tandai dibayar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
