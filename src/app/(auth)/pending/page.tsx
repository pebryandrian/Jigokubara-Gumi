import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Clock3, ShieldAlert, ShieldX } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { logoutAction } from "@/app/(auth)/actions";
import { formatDateTime } from "@/lib/utils";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { GoldDivider } from "@/components/layout/gold-divider";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Profile } from "@/types";

export const metadata: Metadata = {
  title: "Status Pendaftaran",
};

export const dynamic = "force-dynamic";

export default async function PendingPage() {
  const supabase = await createClient().catch(() => null);

  if (!supabase) {
    redirect("/auth-error?alasan=konfigurasi");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profileData, error } = await supabase
    .from("profiles")
    .select(
      "id, ic_name, username, status, rank_id, rejection_reason, created_at, updated_at"
    )
    .eq("id", user.id)
    .maybeSingle();

  if (error || !profileData) {
    redirect("/auth-error?alasan=profil");
  }

  const profile = profileData as Profile;

  if (profile.status === "active") {
    redirect("/dashboard");
  }

  const isRejected = profile.status === "rejected";
  const isSuspended = profile.status === "suspended";

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-3 px-6 pt-2 text-center sm:px-8">
        <span
          className={
            isRejected
              ? "mx-auto flex size-14 items-center justify-center rounded-full border border-status-rejected/35 bg-status-rejected/10"
              : isSuspended
                ? "mx-auto flex size-14 items-center justify-center rounded-full border border-orange-400/35 bg-orange-400/10"
                : "mx-auto flex size-14 items-center justify-center rounded-full border border-status-pending/35 bg-status-pending/10"
          }
        >
          {isRejected ? (
            <ShieldX className="size-7 text-status-rejected" />
          ) : isSuspended ? (
            <ShieldAlert className="size-7 text-orange-300" />
          ) : (
            <Clock3 className="size-7 text-status-pending" />
          )}
        </span>
        <div className="space-y-2">
          <StatusBadge status={profile.status} className="mx-auto" />
          <h1 className="text-xl font-semibold">
            {isRejected
              ? "Pendaftaran ditolak"
              : isSuspended
                ? "Akses ditangguhkan"
                : "Menunggu persetujuan Oyabun"}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {isRejected
              ? "Pendaftaran ini tidak disetujui. Kamu belum dapat mengakses halaman internal organisasi."
              : isSuspended
                ? "Akses akun ini sedang ditangguhkan oleh Oyabun. Hubungi Oyabun untuk klarifikasi."
                : "Akun berhasil dibuat. Oyabun perlu meninjau dan menyetujui pendaftaran sebelum kamu dapat masuk ke dashboard."}
          </p>
        </div>
      </CardHeader>

      <CardContent className="space-y-5 px-6 pb-6 sm:px-8">
        <GoldDivider />

        <dl className="space-y-2.5 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Nama IC</dt>
            <dd className="text-right font-medium">{profile.ic_name}</dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Username</dt>
            <dd className="text-right font-medium">@{profile.username}</dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Email</dt>
            <dd className="max-w-[60%] truncate text-right font-medium">
              {user.email}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Tanggal daftar</dt>
            <dd className="text-right font-medium">
              {formatDateTime(profile.created_at)}
            </dd>
          </div>
        </dl>

        {isRejected && profile.rejection_reason ? (
          <div className="rounded-md border border-status-rejected/30 bg-status-rejected/8 px-3 py-3">
            <p className="mb-1 text-[10px] font-medium tracking-[0.2em] text-status-rejected uppercase">
              Alasan penolakan
            </p>
            <p className="text-sm leading-relaxed text-foreground">
              {profile.rejection_reason}
            </p>
          </div>
        ) : null}

        {isSuspended && profile.rejection_reason ? (
          <div className="rounded-md border border-orange-400/30 bg-orange-400/8 px-3 py-3">
            <p className="mb-1 text-[10px] font-medium tracking-[0.2em] text-orange-300 uppercase">
              Catatan penangguhan
            </p>
            <p className="text-sm leading-relaxed text-foreground">
              {profile.rejection_reason}
            </p>
          </div>
        ) : null}

        {!isRejected && !isSuspended ? (
          <div className="rounded-md border border-border/70 bg-secondary/30 px-4 py-3">
            <p className="mb-2 text-[10px] font-medium tracking-[0.2em] text-gold uppercase">
              Selanjutnya
            </p>
            <ol className="list-inside list-decimal space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              <li>Oyabun meninjau data pendaftaranmu.</li>
              <li>Jabatan ditetapkan saat pendaftaran disetujui.</li>
              <li>Setelah aktif, kamu dapat membuka dashboard.</li>
            </ol>
          </div>
        ) : null}

        <form action={logoutAction}>
          <Button
            type="submit"
            variant="outline"
            className="h-9 w-full border-border/80"
          >
            Keluar dari akun
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}