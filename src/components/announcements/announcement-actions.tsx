"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteAnnouncementAction } from "@/app/(dashboard)/announcements/actions";
import { AnnouncementFormDialog } from "@/components/announcements/announcement-form-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Announcement } from "@/types";

interface AnnouncementActionsProps {
  announcement: Announcement;
}

export function AnnouncementActions({ announcement }: AnnouncementActionsProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    setError(null);

    startTransition(async () => {
      const result = await deleteAnnouncementAction({ id: announcement.id });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pengumuman dihapus.");
      setConfirmOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-1">
      <AnnouncementFormDialog
        announcement={announcement}
        trigger={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={`Ubah pengumuman ${announcement.title}`}
          >
            <Pencil className="size-3.5" />
          </Button>
        }
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setConfirmOpen(true)}
        className="size-7 text-muted-foreground hover:text-status-rejected"
        aria-label={`Hapus pengumuman ${announcement.title}`}
      >
        <Trash2 className="size-3.5" />
      </Button>

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (isPending) return;
          setConfirmOpen(open);
          if (!open) setError(null);
        }}
      >
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="size-4 text-status-rejected" />
              Hapus pengumuman
            </DialogTitle>
            <DialogDescription>
              Pengumuman{" "}
              <span className="font-medium text-foreground">
                “{announcement.title}”
              </span>{" "}
              akan dihapus dari dashboard dan daftar anggota. Tindakan ini
              tercatat di audit log.
            </DialogDescription>
          </DialogHeader>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(false)}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={isPending}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Hapus pengumuman
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
