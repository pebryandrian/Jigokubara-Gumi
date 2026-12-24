"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { saveArchiveDocumentAction } from "@/app/(dashboard)/archives/actions";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ARCHIVE_CATEGORIES,
  type ArchiveCategory,
  type ArchiveDocument,
} from "@/types";
import { formatFileSize } from "@/lib/utils";
import { usePasteImage } from "@/lib/paste-image";

const MAX_BYTES = 20 * 1024 * 1024;

/** Supabase browser client dimuat malas saat unggah/hapus berkas benar-benar dipakai. */
async function getSupabase() {
  const { createClient } = await import("@/lib/supabase/client");
  return createClient();
}
const ALLOWED_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "txt",
  "csv",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "zip",
];

interface ArchiveUploadDialogProps {
  document?: ArchiveDocument;
  trigger: ReactNode;
}

export function ArchiveUploadDialog({
  document,
  trigger,
}: ArchiveUploadDialogProps) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [title, setTitle] = useState(document?.title ?? "");
  const [category, setCategory] = useState<ArchiveCategory>(
    document?.category ?? "Dokumen"
  );
  const [description, setDescription] = useState(document?.description ?? "");
  const [file, setFile] = useState<File | null>(null);

  // Gambar hasil Ctrl+V langsung masuk sebagai berkas arsip selama dialog
  // terbuka.
  usePasteImage(open, (pasted) => handleFile(pasted));

  function reset() {
    setError(null);
    setTitle(document?.title ?? "");
    setCategory(document?.category ?? "Dokumen");
    setDescription(document?.description ?? "");
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) reset();
    else setError(null);
  }

  function handleFile(next: File | null) {
    setError(null);

    if (!next) {
      setFile(null);
      return;
    }

    const extension =
      next.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      setError(
        "Jenis berkas tidak didukung. Gunakan PDF, dokumen Office, gambar, CSV, TXT, atau ZIP."
      );
      return;
    }

    if (next.size > MAX_BYTES) {
      setError("Ukuran berkas maksimal 20 MB.");
      return;
    }

    setFile(next);
    if (title.trim() === "") {
      setTitle(next.name.replace(/\.[^.]+$/, ""));
    }
  }

  async function uploadFile(input: File) {
    const supabase = await getSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) throw new Error("Sesi tidak valid. Silakan masuk ulang.");

    const extension =
      input.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
      "bin";
    const path = `${user.id}/${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("arsip")
      .upload(path, input, {
        contentType: input.type || "application/octet-stream",
        upsert: false,
      });

    if (uploadError) {
      throw new Error(
        "Berkas gagal diunggah. Pastikan bucket arsip sudah dibuat (jalankan supabase/apply_all.sql), lalu coba lagi."
      );
    }

    return path;
  }

  function handleSubmit() {
    setError(null);

    if (title.trim().length < 3) {
      setError("Judul dokumen minimal 3 karakter.");
      return;
    }

    if (!document && !file) {
      setError("Pilih berkas yang akan diarsipkan.");
      return;
    }

    startTransition(async () => {
      let uploadedPath: string | undefined;

      if (file) {
        try {
          uploadedPath = await uploadFile(file);
        } catch (uploadError) {
          setError(
            uploadError instanceof Error
              ? uploadError.message
              : "Berkas gagal diunggah."
          );
          return;
        }
      }

      const result = await saveArchiveDocumentAction({
        id: document?.id,
        title: title.trim(),
        category,
        description: description.trim() || undefined,
        file_path: uploadedPath,
        file_name: file?.name,
        file_size: file?.size,
        mime_type: file?.type || undefined,
      });

      if (result.error) {
        // Bersihkan berkas yang telanjur terunggah agar tidak menumpuk.
        if (uploadedPath) {
          const supabase = await getSupabase();
          await supabase.storage.from("arsip").remove([uploadedPath]);
        }
        setError(result.error);
        return;
      }

      // Ganti berkas lama: hapus objek sebelumnya setelah metadata diperbarui.
      if (uploadedPath && document?.file_path) {
        const supabase = await getSupabase();
        await supabase.storage.from("arsip").remove([document.file_path]);
      }

      toast.success(result.message ?? "Dokumen disimpan.");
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
            <FileUp className="size-4 text-gold" />
            {document ? "Ubah dokumen arsip" : "Unggah dokumen arsip"}
          </DialogTitle>
          <DialogDescription>
            Berkas disimpan di bucket privat dan hanya dapat dibuka pemegang
            izin arsip melalui tautan sementara.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="archive-title">Judul dokumen</Label>
            <Input
              id="archive-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Contoh: Peraturan internal 2026"
              maxLength={120}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="archive-category">Kategori</Label>
            <Select
              value={category}
              onValueChange={(value) => setCategory(value as ArchiveCategory)}
            >
              <SelectTrigger id="archive-category" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ARCHIVE_CATEGORIES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="archive-description">Keterangan (opsional)</Label>
            <Textarea
              id="archive-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Ringkasan isi dokumen atau catatan tambahan."
              rows={3}
              maxLength={500}
              className="text-sm"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="archive-file">
              {document ? "Ganti berkas (opsional)" : "Berkas"}
            </Label>

            {file ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/50 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                  {file.name}
                  <span className="ml-1.5 text-muted-foreground">
                    {formatFileSize(file.size)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleFile(null);
                    if (fileInput.current) fileInput.current.value = "";
                  }}
                  className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-destructive"
                  aria-label="Hapus berkas terpilih"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : (
              <label
                htmlFor="archive-file"
                className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/35 bg-background/40 px-3 py-5 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.06]"
              >
                <Upload className="size-4 text-gold/70" />
                <span className="text-xs text-foreground">
                  Pilih berkas
                </span>
                <span className="text-xs text-muted-foreground">
                  PDF, Office, gambar, CSV, TXT, ZIP · maks 20 MB
                </span>
                <span className="text-[11px] text-muted-foreground">
                  atau tempel gambar dengan Ctrl+V
                </span>
                {document ? (
                  <span className="mt-1 max-w-full truncate text-xs text-muted-foreground">
                    Saat ini: {document.file_name} (
                    {formatFileSize(document.file_size)})
                  </span>
                ) : null}
              </label>
            )}

            <input
              ref={fileInput}
              id="archive-file"
              type="file"
              accept={ALLOWED_EXTENSIONS.map((extension) => `.${extension}`).join(
                ","
              )}
              className="sr-only"
              onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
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
            disabled={isPending}
            className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <FileUp className="size-4" />
            )}
            {document ? "Simpan perubahan" : "Unggah dokumen"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
