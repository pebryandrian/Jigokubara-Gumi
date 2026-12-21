"use client";

import { useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { sendDiscordTestAction } from "@/app/(dashboard)/settings/actions";
import { Button } from "@/components/ui/button";

/**
 * Tombol "Kirim pesan uji" untuk webhook Discord di halaman Pengaturan.
 * Nonaktif bila DISCORD_WEBHOOK_URL belum diatur di environment.
 */
export function DiscordTestButton({ disabled }: { disabled?: boolean }) {
  const [isPending, startTransition] = useTransition();

  function handleSend() {
    startTransition(async () => {
      const result = await sendDiscordTestAction();

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(result.message ?? "Pesan uji terkirim ke Discord.");
    });
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleSend}
      disabled={disabled || isPending}
      className="h-8 gap-1.5 border-gold/25 text-xs hover:border-gold/45"
    >
      {isPending ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        <Send className="size-3.5 text-gold" />
      )}
      Kirim pesan uji
    </Button>
  );
}
