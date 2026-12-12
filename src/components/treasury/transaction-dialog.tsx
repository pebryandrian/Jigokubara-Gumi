"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PlusCircle } from "lucide-react";
import { toast } from "sonner";
import { recordTransactionAction } from "@/app/(dashboard)/treasury/actions";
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
import type { TreasuryAccount, TreasuryTransactionType } from "@/types";

interface TransactionDialogProps {
  accounts: TreasuryAccount[];
  defaultAccountId?: string;
  trigger: ReactNode;
}

const TYPES: { value: Exclude<TreasuryTransactionType, "penarikan">; label: string }[] = [
  { value: "masuk", label: "Pemasukan" },
  { value: "setoran", label: "Setoran anggota" },
  { value: "keluar", label: "Pengeluaran" },
];

export function TransactionDialog({
  accounts,
  defaultAccountId,
  trigger,
}: TransactionDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [accountId, setAccountId] = useState(
    defaultAccountId ?? accounts[0]?.id ?? ""
  );
  const [type, setType] = useState<"masuk" | "keluar" | "setoran">("masuk");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const account = accounts.find((row) => row.id === accountId);
  const parsedAmount = Number(amount);
  const balanceAfter =
    account && Number.isFinite(parsedAmount)
      ? type === "keluar"
        ? account.balance - parsedAmount
        : account.balance + parsedAmount
      : account?.balance ?? 0;

  function reset() {
    setType("masuk");
    setAmount("");
    setDescription("");
    setReference("");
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

    if (!accountId) {
      setError("Pilih akun saldo terlebih dahulu.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Nominal harus lebih dari nol.");
      return;
    }
    if (description.trim().length < 3) {
      setError("Keterangan wajib diisi minimal 3 karakter.");
      return;
    }
    if (type === "keluar" && account && parsedAmount > account.balance) {
      setError(
        `Saldo ${account.name} tidak mencukupi (tersedia ${formatCurrency(
          account.balance
        )}).`
      );
      return;
    }

    startTransition(async () => {
      const result = await recordTransactionAction({
        account_id: accountId,
        type,
        amount: parsedAmount,
        description: description.trim(),
        reference: reference.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Transaksi tercatat.");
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
            <PlusCircle className="size-4 text-gold" />
            Catat transaksi
          </DialogTitle>
          <DialogDescription>
            Pemasukan, setoran, dan pengeluaran langsung mengubah saldo dan
            tercatat di audit log. Penarikan harus lewat pengajuan.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="trx-account">Akun saldo</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger id="trx-account" className="w-full">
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
            </div>

            <div className="space-y-2">
              <Label htmlFor="trx-type">Jenis</Label>
              <Select
                value={type}
                onValueChange={(value) =>
                  setType(value as "masuk" | "keluar" | "setoran")
                }
              >
                <SelectTrigger id="trx-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPES.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="trx-amount">Nominal</Label>
            <Input
              id="trx-amount"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="Contoh: 150000"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="trx-description">Keterangan</Label>
            <Textarea
              id="trx-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Contoh: Penjualan 10 paket Bulu Ayam."
              maxLength={300}
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="trx-reference">Referensi (opsional)</Label>
            <Input
              id="trx-reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Contoh: nama anggota penyetor"
              maxLength={120}
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Saldo setelah dicatat</span>
          <span
            className={`tnum font-semibold ${
              balanceAfter < 0 ? "text-status-rejected" : "text-foreground"
            }`}
          >
            {new Intl.NumberFormat("id-ID").format(balanceAfter)}
          </span>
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
              <PlusCircle className="size-4" />
            )}
            Simpan transaksi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
