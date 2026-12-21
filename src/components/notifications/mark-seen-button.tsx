"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { markNotificationsSeenAction } from "@/app/(dashboard)/ringkasan/actions";
import { Button } from "@/components/ui/button";

interface MarkSeenButtonProps {
  unread: number;
}

export function MarkSeenButton({ unread }: MarkSeenButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function handleClick() {
    startTransition(async () => {
      const result = await markNotificationsSeenAction();
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.message ?? "Pemberitahuan ditandai sudah dibaca.");
      router.refresh();
    });
  }

  if (unread <= 0) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleClick}
      disabled={isPending}
      className="h-8 gap-1.5 text-xs text-gold/90 hover:text-gold"
    >
      {isPending ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <CheckCheck className="size-3.5" />
      )}
      Tandai sudah dibaca
    </Button>
  );
}
