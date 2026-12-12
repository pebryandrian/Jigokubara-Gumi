"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cancelBusinessDealAction } from "@/app/(dashboard)/bisnis/actions";
import { Button } from "@/components/ui/button";

interface CancelBusinessButtonProps {
  dealId: string;
}

export function CancelBusinessButton({ dealId }: CancelBusinessButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleCancel() {
    startTransition(async () => {
      const result = await cancelBusinessDealAction({ deal_id: dealId });

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(result.message ?? "Transaksi bisnis dibatalkan.");
      router.refresh();
    });
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleCancel}
      disabled={isPending}
      className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
    >
      {isPending ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <X className="size-4" />
      )}
      Batalkan
    </Button>
  );
}
