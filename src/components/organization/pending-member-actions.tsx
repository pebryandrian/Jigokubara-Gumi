"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, ShieldX, X } from "lucide-react";
import { toast } from "sonner";
import {
  approveMemberAction,
  rejectMemberAction,
} from "@/app/(dashboard)/organization/actions";
import { Button } from "@/components/ui/button";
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

interface PendingMemberActionsProps {
  member: {
    id: string;
    ic_name: string;
    username: string;
  };
  ranks: { id: string; name: string }[];
}

type Mode = "approve" | "reject" | null;

export function PendingMemberActions({ member, ranks }: PendingMemberActionsProps) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [rankId, setRankId] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function close() {
    if (isPending) return;
    setMode(null);
    setError(null);
    setRankId("");
    setReason("");
  }

  function handleApprove() {
    setError(null);
    if (!rankId) {
      setError("Pilih jabatan terlebih dahulu.");
      return;
    }

    startTransition(async () => {
      const result = await approveMemberAction({
        user_id: member.id,
        rank_id: rankId,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pendaftaran disetujui.");
      setMode(null);
      router.refresh();
    });
  }

  function handleReject() {
    setError(null);
    if (reason.trim().length < 5) {
      setError("Alasan penolakan wajib diisi minimal 5 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await rejectMemberAction({
        user_id: member.id,
        reason: reason.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pendaftaran ditolak.");
      setMode(null);
      router.refresh();
    });
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          onClick={() => setMode("approve")}
          className="h-7 gap-1 bg-status-approved/15 text-[11px] text-status-approved hover:bg-status-approved/25"
        >
          <Check className="size-3.5" />
          Setujui
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setMode("reject")}
          className="h-7 gap-1 text-[11px] text-status-rejected hover:bg-destructive/10 hover:text-status-rejected"
        >
          <X className="size-3.5" />
          Tolak
        </Button>
      </div>

      <Dialog open={mode === "approve"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Setujui pendaftaran</DialogTitle>
            <DialogDescription>
              Tetapkan jabatan untuk{" "}
              <span className="font-medium text-foreground">
                {member.ic_name}
              </span>{" "}
              (@{member.username}). Anggota langsung berstatus aktif setelah
              disetujui.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="approve-rank">Jabatan</Label>
            <Select value={rankId} onValueChange={setRankId}>
              <SelectTrigger id="approve-rank" className="w-full">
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
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Oyabun otomatis memiliki seluruh izin. Waka mengelola operasional
              brankas, sedangkan Aniki hanya melihat katalog serta mengajukan
              withdraw dan setoran.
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
              onClick={handleApprove}
              disabled={isPending}
              className="bg-gold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              Setujui sebagai {ranks.find((rank) => rank.id === rankId)?.name ?? "anggota"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "reject"} onOpenChange={(open) => !open && close()}>
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldX className="size-4 text-status-rejected" />
              Tolak pendaftaran
            </DialogTitle>
            <DialogDescription>
              Alasan penolakan wajib diisi dan akan terlihat oleh pemohon pada
              halaman status.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="reject-reason">Alasan penolakan</Label>
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contoh: Data nama IC tidak sesuai dengan karakter di server."
              maxLength={500}
              rows={4}
            />
            <p className="text-[11px] text-muted-foreground">
              {reason.trim().length}/500 karakter (minimal 5).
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
              onClick={handleReject}
              disabled={isPending}
            >
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
              Tolak pendaftaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}