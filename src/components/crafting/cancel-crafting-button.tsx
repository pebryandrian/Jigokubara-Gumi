"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { cancelCraftingAction } from "@/app/(dashboard)/crafting/actions";
import { Button } from "@/components/ui/button";

interface CancelCraftingButtonProps {
  requestId: string;
}

export function CancelCraftingButton({
  requestId,
}: CancelCraftingButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleCancel() {
    startTransition(async () => {
      const result = await cancelCraftingAction({ request_id: requestId });

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(result.message ?? "Permintaan crafting dibatalkan.");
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
      className="h-6 gap-1 px-2 text-[10px] text-muted-foreground hover:text-destructive"
    >
      {isPending ? (
        <Loader2 className="size-3 animate-spin" />
      ) : (
        <X className="size-3" />
      )}
      Batalkan
    </Button>
  );
}
