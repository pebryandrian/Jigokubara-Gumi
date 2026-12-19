"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { HandCoins, ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { submitDepositAction } from "@/app/(dashboard)/deposits/actions";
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
import { Money } from "@/components/ui/money";
import { STOCK_UNIT_LABEL, priceUnitLabel, proportionalAmount } from "@/lib/stock";
import {
  ACCEPTED_PROOF_TYPES,
  uploadProofFile,
  validateProofFile,
} from "@/lib/proof-upload";
import type { ItemUnit } from "@/types";

interface DepositDialogProps {
  item: {
    id: string;
    name: string;
    unit: ItemUnit;
    deposit_price: number | null;
    pack_size?: number;
  };
  target?: {
    target_quantity: number;
    remaining: number;
  } | null;
  /**
   * Konteks pemakaian: "deposit" di halaman Deposit/Withdraw,
   * "setoran" di halaman Setoran Wajib. Istilah menyesuaikan konteks.
   */
  mode?: "deposit" | "setoran";
  trigger: ReactNode;
}

const LABELS = {
  deposit: {
    title: "Deposit ke brankas",
    priceLabel: "Harga deposit",
    valueLabel: "Nilai deposit",
    submit: "Kirim deposit",
    success: "Deposit dikirim.",
  },
  setoran: {
    title: "Lapor setoran",
    priceLabel: "Harga setor",
    valueLabel: "Nilai setoran",
    submit: "Kirim setoran",
    success: "Setoran dikirim.",
  },
} as const;

export function DepositDialog({
  item,
  target,
  mode = "deposit",
  trigger,
}: DepositDialogProps) {
  const labels = LABELS[mode];
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const initialQuantity = String(
    target ? Math.max(1, target.remaining || 1) : 1
  );
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(initialQuantity);
  const [note, setNote] = useState("");
  const [payment, setPayment] = useState<"lunas" | "hutang">("hutang");
  const [proof, setProof] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const parsed = Number(quantity);
  const valid = Number.isInteger(parsed) && parsed > 0;
  const value =
    valid && item.deposit_price !== null
      ? proportionalAmount(item.deposit_price, parsed, item.pack_size ?? 1)
      : null;

  function resetForm() {
    setError(null);
    setNote("");
    setPayment("hutang");
    setQuantity(initialQuantity);
    setProof(null);
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofPreview(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (!next) resetForm();
  }

  function handleFile(file: File | null) {
    setError(null);

    if (!file) {
      setProof(null);
      if (proofPreview) URL.revokeObjectURL(proofPreview);
      setProofPreview(null);
      return;
    }

    const invalid = validateProofFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }

    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProof(file);
    setProofPreview(URL.createObjectURL(file));
  }

  function handleSubmit() {
    setError(null);

    if (!valid) {
      setError("Jumlah harus bilangan bulat minimal 1.");
      return;
    }

    startTransition(async () => {
      let proofPath: string | undefined;

      try {
        if (proof) proofPath = await uploadProofFile(proof);
      } catch (uploadError) {
        setError(
          uploadError instanceof Error
            ? uploadError.message
            : "Bukti gagal diunggah."
        );
        return;
      }

      const result = await submitDepositAction({
        item_id: item.id,
        quantity: parsed,
        note: note.trim() || undefined,
        proof_path: proofPath,
        payment_status: payment,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? labels.success);
      setOpen(false);
      resetForm();
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel max-h-[90vh] overflow-y-auto border-gold/20 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HandCoins className="size-4 text-gold" />
            {labels.title}
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{item.name}</span>
            {target
              ? ` — target ${target.target_quantity} ${STOCK_UNIT_LABEL} per periode.`
              : ` — dicatat per ${STOCK_UNIT_LABEL}.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="deposit-quantity">Jumlah deposit</Label>
          <Input
            id="deposit-quantity"
            inputMode="numeric"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="deposit-note">Catatan (opsional)</Label>
          <Textarea
            id="deposit-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Contoh: Diserahkan ke brankas markas."
            maxLength={300}
            rows={2}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Pembayaran nilai</Label>
          <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
            <button
              type="button"
              onClick={() => setPayment("lunas")}
              aria-pressed={payment === "lunas"}
              className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                payment === "lunas"
                  ? "bg-status-approved/20 text-status-approved"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Lunas
            </button>
            <button
              type="button"
              onClick={() => setPayment("hutang")}
              aria-pressed={payment === "hutang"}
              className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                payment === "hutang"
                  ? "bg-status-pending/20 text-status-pending"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Hutang
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            {payment === "hutang"
              ? "Masuk antrean Pendapatan."
              : "Tidak masuk antrean Pendapatan."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">Bukti screenshot (opsional)</Label>

          {proofPreview ? (
            <div className="relative overflow-hidden rounded-lg border border-border bg-background/60">
              <Image
                src={proofPreview}
                alt="Pratinjau bukti"
                width={480}
                height={270}
                unoptimized
                className="max-h-28 w-full object-contain"
              />
              <button
                type="button"
                onClick={() => {
                  handleFile(null);
                  if (fileInput.current) fileInput.current.value = "";
                }}
                disabled={isPending}
                className="absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-destructive"
                aria-label="Hapus bukti"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <label
              htmlFor={`${mode}-proof`}
              className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/35 bg-background/40 px-3 py-4 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.06]"
            >
              <ImagePlus className="size-4 text-gold/70" />
              <span className="text-xs text-foreground">
                Unggah screenshot
              </span>
              <span className="text-xs text-muted-foreground">
                PNG/JPG/WEBP · maks 5 MB
              </span>
            </label>
          )}

          <input
            ref={fileInput}
            id={`${mode}-proof`}
            type="file"
            accept={ACCEPTED_PROOF_TYPES.join(",")}
            className="sr-only"
            disabled={isPending}
            onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
          />
        </div>

        <div className="space-y-1.5 rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">
              {labels.priceLabel} / {priceUnitLabel(item.unit).toLowerCase()}
            </span>
            <Money
              value={item.deposit_price}
              className="text-xs font-medium text-foreground"
              mutedClassName="text-xs"
            />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{labels.valueLabel}</span>
            <Money
              value={value}
              className="text-sm font-semibold text-gold"
              mutedClassName="text-xs"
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
            disabled={isPending || item.deposit_price === null}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <HandCoins className="size-4" />
            )}
            {labels.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
