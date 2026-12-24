"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, Copy, KeyRound, ShieldCheck, UserCog } from "lucide-react";
import { toast } from "sonner";
import {
  changeMemberRankAction,
  createPasswordResetLinkAction,
  setMemberStatusAction,
} from "@/app/(dashboard)/organization/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import type { MemberStatus } from "@/types";

interface MemberActionsProps {
  member: {
    id: string;
    ic_name: string;
    username: string;
    rank_id: string | null;
    status: MemberStatus;
  };
  ranks: { id: string; name: string }[];
  isSelf: boolean;
}

type Mode = "rank" | "status" | "reset" | null;

const STATUS_OPTIONS: { value: MemberStatus; label: string }[] = [
  { value: "active", label: "Aktif" },
  { value: "suspended", label: "Ditangguhkan" },
  { value: "rejected", label: "Ditolak" },
  { value: "pending", label: "Menunggu" },
];

export function MemberActions({ member, ranks, isSelf }: MemberActionsProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [rankId, setRankId] = useState(member.rank_id ?? "");
  const [status, setStatus] = useState<MemberStatus>(member.status);
  const [reason, setReason] = useState("");
  const [resetUrl, setResetUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (isSelf) {
    return (
      <Badge
        variant="outline"
        className="border-border/70 text-xs text-muted-foreground"
      >
        Akun Anda
      </Badge>
    );
  }

  function close() {
    if (isPending) return;
    setMode(null);
    setError(null);
    setReason("");
    setResetUrl(null);
  }

  function handleResetLink() {
    setError(null);
    setResetUrl(null);

    startTransition(async () => {
      const result = await createPasswordResetLinkAction({
        user_id: member.id,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      setResetUrl(result.url ?? null);
      toast.success(result.message ?? "Tautan reset sandi dibuat.");
    });
  }

  async function handleCopyResetLink() {
    if (!resetUrl) return;
    try {
      await navigator.clipboard.writeText(resetUrl);
      toast.success("Tautan disalin.");
    } catch {
      toast.error("Gagal menyalin. Salin manual dari kotak.");
    }
  }

  function handleRank() {
    setError(null);
    if (!rankId) {
      setError("Pilih jabatan terlebih dahulu.");
      return;
    }

    startTransition(async () => {
      const result = await changeMemberRankAction({
        user_id: member.id,
        rank_id: rankId,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Jabatan diperbarui.");
      setMode(null);
      router.refresh();
    });
  }

  function handleStatus() {
    setError(null);
    if (status === "rejected" && reason.trim().length < 5) {
      setError("Alasan penolakan wajib diisi minimal 5 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await setMemberStatusAction({
        user_id: member.id,
        status,
        reason: status === "rejected" ? reason.trim() : undefined,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Status diperbarui.");
      setMode(null);
      router.refresh();
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground"
            aria-label={`Aksi untuk ${member.ic_name}`}
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuLabel className="text-[11px] tracking-[0.18em] text-muted-foreground uppercase">
            Kelola anggota
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setMode("rank")}>
            <UserCog className="size-4 text-gold" />
            Ubah jabatan
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setMode("status")}>
            <ShieldCheck className="size-4 text-gold" />
            Ubah status
          </DropdownMenuItem>
          {member.status === "active" ? (
            <DropdownMenuItem onSelect={() => setMode("reset")}>
              <KeyRound className="size-4 text-gold" />
              Tautan reset sandi
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={mode === "rank"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah jabatan</DialogTitle>
            <DialogDescription>
              Jabatan baru untuk {member.ic_name} (@{member.username}). Izin
              mengikuti jabatan yang dipilih.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor={`rank-${member.id}`}>Jabatan</Label>
            <Select value={rankId} onValueChange={setRankId}>
              <SelectTrigger id={`rank-${member.id}`} className="w-full">
                <SelectValue placeholder="Pilih jabatan" />
              </SelectTrigger>
              <SelectContent>
                {ranks.map((rank) => (
                  <SelectItem key={rank.id} value={rank.id}>
                    {rank.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={isPending}>
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleRank}
              disabled={isPending}
              className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <UserCog className="size-4" />}
              Simpan jabatan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "status"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah status anggota</DialogTitle>
            <DialogDescription>
              Status menentukan apakah {member.ic_name} dapat mengakses halaman
              internal. Perubahan dicatat di audit log.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor={`status-${member.id}`}>Status</Label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as MemberStatus)}
              >
                <SelectTrigger id={`status-${member.id}`} className="w-full">
                  <SelectValue placeholder="Pilih status" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {status === "rejected" ? (
              <div className="space-y-2">
                <Label htmlFor={`reason-${member.id}`}>Alasan penolakan</Label>
                <Textarea
                  id={`reason-${member.id}`}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Alasan wajib diisi minimal 5 karakter."
                  maxLength={500}
                  rows={3}
                />
              </div>
            ) : null}

            <p className="rounded-md border border-border/60 bg-secondary/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              Status <span className="text-foreground">Ditolak</span> menghapus
              jabatan anggota. Status <span className="text-foreground">Aktif</span>{" "}
              tanpa jabatan berarti anggota biasa.
            </p>
          </div>

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={isPending}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleStatus}
              disabled={isPending}
            >
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
              Simpan status
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "reset"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Buat tautan reset sandi</DialogTitle>
            <DialogDescription>
              Tautan atur ulang sandi untuk {member.ic_name} (@{member.username}).
              Berlaku sekali dan kedaluwarsa sekitar 1 jam.
            </DialogDescription>
          </DialogHeader>

          {resetUrl ? (
            <div className="space-y-2">
              <Label htmlFor={`reset-link-${member.id}`}>
                Tautan atur ulang sandi
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id={`reset-link-${member.id}`}
                  readOnly
                  value={resetUrl}
                  onFocus={(event) => event.currentTarget.select()}
                  className="text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0 gap-1.5"
                  onClick={handleCopyResetLink}
                >
                  <Copy className="size-3.5" />
                  Salin
                </Button>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Salin dan kirim ke anggota lewat Discord atau WhatsApp. Anggota
                membuka tautan, memasukkan kata sandi baru, lalu masuk ulang.
              </p>
            </div>
          ) : (
            <p className="rounded-md border border-border/60 bg-secondary/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              Tautan hanya untuk anggota aktif dan tidak disimpan di aplikasi.
            </p>
          )}

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={isPending}
            >
              Tutup
            </Button>
            {resetUrl ? null : (
              <Button
                type="button"
                onClick={handleResetLink}
                disabled={isPending}
                className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
              >
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <KeyRound className="size-4" />
                )}
                Buat tautan
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}