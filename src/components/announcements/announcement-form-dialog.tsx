"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BellRing, Loader2, Megaphone, Pin } from "lucide-react";
import { toast } from "sonner";
import { saveAnnouncementAction } from "@/app/(dashboard)/announcements/actions";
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
import type { Announcement } from "@/types";

interface AnnouncementFormDialogProps {
  announcement?: Announcement;
  trigger: ReactNode;
}

export function AnnouncementFormDialog({
  announcement,
  trigger,
}: AnnouncementFormDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [title, setTitle] = useState(announcement?.title ?? "");
  const [body, setBody] = useState(announcement?.body ?? "");
  const [pinned, setPinned] = useState(announcement?.is_pinned ?? false);
  const [popup, setPopup] = useState(announcement?.is_popup ?? false);

  function reset() {
    setError(null);
    setTitle(announcement?.title ?? "");
    setBody(announcement?.body ?? "");
    setPinned(announcement?.is_pinned ?? false);
    setPopup(announcement?.is_popup ?? false);
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) reset();
    else setError(null);
  }

  function handleSubmit() {
    setError(null);

    if (title.trim().length < 3) {
      setError("Judul pengumuman minimal 3 karakter.");
      return;
    }
    if (body.trim().length < 5) {
      setError("Isi pengumuman minimal 5 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await saveAnnouncementAction({
        id: announcement?.id,
        title: title.trim(),
        body: body.trim(),
        is_pinned: pinned,
        is_popup: popup,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pengumuman disimpan.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel max-h-[92vh] overflow-y-auto border-gold/20 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="size-4 text-gold" />
            {announcement ? "Ubah pengumuman" : "Pengumuman baru"}
          </DialogTitle>
          <DialogDescription>
            Pengumuman langsung terbaca seluruh anggota aktif dan tampil di
            dashboard.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="announcement-title">Judul</Label>
            <Input
              id="announcement-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Contoh: Jadwal perang KKMC"
              maxLength={120}
            />
            <p className="text-xs text-muted-foreground">
              {title.trim().length}/120 (minimal 3)
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="announcement-body">Isi pengumuman</Label>
            <Textarea
              id="announcement-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Tulis informasi lengkapnya di sini."
              rows={7}
              maxLength={4000}
              className="text-sm"
            />
            <p className="text-xs text-muted-foreground">
              {body.trim().length}/4000 (minimal 5)
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPinned((value) => !value)}
            aria-pressed={pinned}
            className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
              pinned
                ? "border-gold/45 bg-gold/10"
                : "border-border bg-background/40 hover:border-gold/30"
            }`}
          >
            <span className="flex items-center gap-2 text-xs">
              <Pin
                className={`size-4 ${pinned ? "text-gold" : "text-muted-foreground"}`}
              />
              <span className="font-medium text-foreground">Sematkan</span>
              <span className="text-muted-foreground">
                tampil paling atas
              </span>
            </span>
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                pinned ? "bg-gold" : "bg-muted"
              }`}
            >
              <span
                className={`absolute size-3 rounded-full bg-background transition-all ${
                  pinned ? "left-3.5" : "left-0.5"
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPopup((value) => !value)}
            aria-pressed={popup}
            className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
              popup
                ? "border-gold/45 bg-gold/10"
                : "border-border bg-background/40 hover:border-gold/30"
            }`}
          >
            <span className="flex items-center gap-2 text-xs">
              <BellRing
                className={`size-4 ${popup ? "text-gold" : "text-muted-foreground"}`}
              />
              <span className="font-medium text-foreground">
                Popup saat masuk web
              </span>
              <span className="text-muted-foreground">sekali per sesi</span>
            </span>
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                popup ? "bg-gold" : "bg-muted"
              }`}
            >
              <span
                className={`absolute size-3 rounded-full bg-background transition-all ${
                  popup ? "left-3.5" : "left-0.5"
                }`}
              />
            </span>
          </button>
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
              <Megaphone className="size-4" />
            )}
            {announcement ? "Simpan perubahan" : "Terbitkan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
