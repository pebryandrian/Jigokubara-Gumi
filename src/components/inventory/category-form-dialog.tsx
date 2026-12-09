"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FolderPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveCategoryAction } from "@/app/(dashboard)/kelola/actions";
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
import type { Category } from "@/types";

interface CategoryFormDialogProps {
  category?: Category;
  trigger: ReactNode;
}

export function CategoryFormDialog({
  category,
  trigger,
}: CategoryFormDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category?.name ?? "");
  const [description, setDescription] = useState(category?.description ?? "");
  const [sortOrder, setSortOrder] = useState(String(category?.sort_order ?? 0));
  const [isActive, setIsActive] = useState(category?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleOpenChange(next: boolean) {
    if (isPending) return;
    setOpen(next);
    if (next) {
      setName(category?.name ?? "");
      setDescription(category?.description ?? "");
      setSortOrder(String(category?.sort_order ?? 0));
      setIsActive(category?.is_active ?? true);
      setError(null);
    }
  }

  function handleSubmit() {
    setError(null);

    if (name.trim().length < 2) {
      setError("Nama kategori minimal 2 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await saveCategoryAction({
        id: category?.id ?? null,
        name: name.trim(),
        description: description.trim() || undefined,
        sort_order: Number(sortOrder) || 0,
        is_active: isActive,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Kategori disimpan.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderPlus className="size-4 text-gold" />
            {category ? "Ubah kategori" : "Tambah kategori"}
          </DialogTitle>
          <DialogDescription>
            Kategori menentukan pengelompokan barang di katalog brankas.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="category-name">Nama kategori</Label>
            <Input
              id="category-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Disnaker"
              maxLength={60}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="category-description">Deskripsi</Label>
            <Textarea
              id="category-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Keterangan singkat kategori (opsional)."
              maxLength={500}
              rows={2}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="category-sort">Urutan tampil</Label>
            <Input
              id="category-sort"
              inputMode="numeric"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="size-4 accent-gold"
            />
            Kategori aktif
          </label>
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
              <FolderPlus className="size-4" />
            )}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
