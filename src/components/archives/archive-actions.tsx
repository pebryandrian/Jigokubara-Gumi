"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteArchiveDocumentAction } from "@/app/(dashboard)/archives/actions";
import { ArchiveUploadDialog } from "@/components/archives/archive-upload-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ArchiveDocument } from "@/types";

interface ArchiveActionsProps {
  document: ArchiveDocument;
}

export function ArchiveActions({ document }: ArchiveActionsProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleDelete() {
    setError(null);

    startTransition(async () => {
      const result = await deleteArchiveDocumentAction({ id: document.id });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Dokumen arsip dihapus.");
      setConfirmOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-1">
      <ArchiveUploadDialog
        document={document}
        trigger={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-foreground"
            aria-label={`Ubah dokumen ${document.title}`}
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
        aria-label={`Hapus dokumen ${document.title}`}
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
              Hapus dokumen arsip
            </DialogTitle>
            <DialogDescription>
              Dokumen{" "}
              <span className="font-medium text-foreground">
                “{document.title}”
              </span>{" "}
              beserta berkasnya akan dihapus permanen. Tindakan ini tercatat di
              audit log.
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
              Hapus dokumen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
