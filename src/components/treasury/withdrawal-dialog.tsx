"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BanknoteArrowDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { requestWithdrawalAction } from "@/app/(dashboard)/treasury/actions";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency } from "@/lib/currency";
import type { TreasuryAccount } from "@/types";

interface WithdrawalDialogProps {
  accounts: TreasuryAccount[];
  defaultAccountId?: string;
  trigger: ReactNode;
}

export function WithdrawalDialog({
  accounts,
  defaultAccountId,
  trigger,
}: WithdrawalDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState(
    defaultAccountId ?? accounts[0]?.id ?? ""
  );
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const account = accounts.find((row) => row.id === accountId);

  function reset() {
    setAmount("");
    setDescription("");
    setError(null);
    setAccountId(defaultAccountId ?? accounts[0]?.id ?? "");
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) reset();
  }

  function handleSubmit() {
    setError(null);
    const parsedAmount = Number(amount);

    if (!accountId) {
      setError("Pilih akun saldo terlebih dahulu.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Nominal harus lebih dari nol.");
      return;
    }
    if (description.trim().length < 3) {
      setError("Keperluan penarikan wajib diisi minimal 3 karakter.");
      return;
    }
    if (account && parsedAmount > account.balance) {
      setError(
        `Saldo ${account.name} tidak mencukupi (tersedia ${formatCurrency(
          account.balance
        )}).`
      );
      return;
    }

    startTransition(async () => {
      const result = await requestWithdrawalAction({
        account_id: accountId,
        amount: parsedAmount,
        description: description.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pengajuan penarikan dikirim.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel border-gold/20 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BanknoteArrowDown className="size-4 text-gold" />
            Ajukan penarikan
          </DialogTitle>
          <DialogDescription>
            Penarikan berstatus menunggu sampai Oyabun menyetujui. Saldo baru
            berkurang setelah disetujui.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="wd-account">Akun saldo</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger id="wd-account" className="w-full">
                <SelectValue placeholder="Pilih akun" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((row) => (
                  <SelectItem key={row.id} value={row.id}>
                    {row.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {account ? (
              <p className="text-xs text-muted-foreground">
                Saldo tersedia:{" "}
                <span className="tnum font-medium text-foreground">
                  {new Intl.NumberFormat("id-ID").format(account.balance)}
                </span>
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="wd-amount">Nominal</Label>
            <Input
              id="wd-amount"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Contoh: 50000"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="wd-description">Keperluan</Label>
            <Textarea
              id="wd-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Contoh: Beli perlengkapan operasi malam ini."
              maxLength={300}
              rows={2}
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
            disabled={isPending}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <BanknoteArrowDown className="size-4" />
            )}
            Kirim pengajuan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
