"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Settings2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  deleteDepositRuleAction,
  saveDepositRuleAction,
} from "@/app/(dashboard)/deposits/actions";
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
import { priceUnitLabel, STOCK_UNIT_LABEL } from "@/lib/stock";
import {
  DEPOSIT_PERIOD_LABELS,
  type DepositPeriod,
  type DepositRule,
  type ItemUnit,
} from "@/types";

interface RuleItemOption {
  id: string;
  name: string;
  unit: ItemUnit;
  deposit_price: number | null;
}

interface DepositRuleDialogProps {
  items: RuleItemOption[];
  rule?: DepositRule;
  trigger: ReactNode;
}

export function DepositRuleDialog({
  items,
  rule,
  trigger,
}: DepositRuleDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [itemId, setItemId] = useState(rule?.item_id ?? items[0]?.id ?? "");
  const [target, setTarget] = useState(String(rule?.target_quantity ?? 10));
  const [period, setPeriod] = useState<DepositPeriod>(rule?.period ?? "mingguan");
  const [note, setNote] = useState(rule?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const selected = items.find((item) => item.id === itemId);

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) {
      setError(null);
      setItemId(rule?.item_id ?? items[0]?.id ?? "");
      setTarget(String(rule?.target_quantity ?? 10));
      setPeriod(rule?.period ?? "mingguan");
      setNote(rule?.note ?? "");
    }
  }

  function handleSubmit() {
    setError(null);
    const parsedTarget = Number(target);

    if (!itemId) {
      setError("Pilih barang terlebih dahulu.");
      return;
    }
    if (!Number.isInteger(parsedTarget) || parsedTarget < 1) {
      setError("Target harus bilangan bulat minimal 1.");
      return;
    }
    if (selected && selected.deposit_price === null) {
      setError(
        "Harga deposit barang ini belum ditentukan. Atur dulu di Kelola Barang."
      );
      return;
    }

    startTransition(async () => {
      const result = await saveDepositRuleAction({
        item_id: itemId,
        target_quantity: parsedTarget,
        period,
        is_active: true,
        note: note.trim() || undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Aturan setoran disimpan.");
      setOpen(false);
      router.refresh();
    });
  }

  function handleDelete() {
    if (!rule) return;
    setError(null);

    startTransition(async () => {
      const result = await deleteDepositRuleAction({ rule_id: rule.id });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Aturan dihapus.");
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
            <Settings2 className="size-4 text-gold" />
            {rule ? "Ubah aturan setoran" : "Tambah barang wajib setor"}
          </DialogTitle>
          <DialogDescription>
            Tentukan barang, target jumlah, dan periode kewajiban setoran.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="rule-item">Barang</Label>
            <Select
              value={itemId}
              onValueChange={setItemId}
              disabled={Boolean(rule)}
            >
              <SelectTrigger id="rule-item" className="w-full">
                <SelectValue placeholder="Pilih barang" />
              </SelectTrigger>
              <SelectContent position="popper" sideOffset={4}>
                {items.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                    {item.deposit_price === null ? " (harga setor kosong)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selected ? (
              <p className="text-xs text-muted-foreground">
                Target dalam {STOCK_UNIT_LABEL} · Harga setor{" "}
                {selected.deposit_price === null
                  ? "belum ditentukan"
                  : new Intl.NumberFormat("id-ID").format(selected.deposit_price)}{" "}
                per {priceUnitLabel(selected.unit)}
              </p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rule-target">Target per periode</Label>
              <Input
                id="rule-target"
                inputMode="numeric"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="rule-period">Periode</Label>
              <Select
                value={period}
                onValueChange={(value) => setPeriod(value as DepositPeriod)}
              >
                <SelectTrigger id="rule-period" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" sideOffset={4}>
                  {(["harian", "mingguan"] as DepositPeriod[]).map((option) => (
                    <SelectItem key={option} value={option}>
                      {DEPOSIT_PERIOD_LABELS[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="rule-note">Catatan (opsional)</Label>
            <Textarea
              id="rule-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Contoh: Setoran mingguan wajib semua anggota."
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

        <DialogFooter className="gap-2 sm:justify-between">
          {rule ? (
            <Button
              type="button"
              variant="ghost"
              onClick={handleDelete}
              disabled={isPending}
              className="gap-1.5 text-status-rejected hover:bg-destructive/10 hover:text-status-rejected"
            >
              <Trash2 className="size-4" />
              Hapus aturan
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
                <Settings2 className="size-4" />
              )}
              Simpan
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
