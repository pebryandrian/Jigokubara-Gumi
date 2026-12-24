import type { Metadata } from "next";
import { AtSign, CalendarDays, IdCard, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/layout/page-header";
import { PasswordForm } from "@/components/profile/password-form";
import { MfaCard } from "@/components/profile/mfa-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatDate, getInitials } from "@/lib/utils";

export const metadata: Metadata = { title: "Profil Saya" };

async function getMfaEnabled(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) return false;
    return data.totp.length > 0;
  } catch {
    return false;
  }
}

export default async function ProfilePage() {
  const current = await requireActiveMember();
  const { profile, user } = current;
  const displayName = profile.ic_name || profile.username;
  const mfaEnabled = current.isOyabun ? await getMfaEnabled() : false;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Akun"
        title="Profil Saya"
        description="Data akun, kata sandi, dan keamanan."
      />

      <Card className="surface-panel border-gold/15">
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-4">
            <Avatar className="size-14 border border-gold/25">
              <AvatarFallback className="bg-gold/10 text-base font-semibold text-gold">
                {getInitials(displayName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate font-heading text-base font-semibold text-foreground">
                {displayName}
              </p>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <AtSign className="size-3.5" />
                {profile.username}
                <span className="mx-1">·</span>
                <ShieldCheck className="size-3.5 text-gold" />
                <span className="font-medium text-gold/90">
                  {profile.rank?.name ?? "Anggota"}
                </span>
              </p>
            </div>
          </div>
          <div className="flex flex-col items-start gap-1.5 text-xs text-muted-foreground sm:items-end">
            <StatusBadge status={profile.status} />
            <span className="inline-flex items-center gap-1.5">
              <Mail className="size-3.5" />
              {user.email ?? "-"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" />
              Bergabung {formatDate(profile.created_at)}
            </span>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="surface-panel border-gold/15">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <IdCard className="size-4 text-gold" />
              Identitas
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Nama IC</dt>
                <dd className="truncate font-medium text-foreground">
                  {profile.ic_name}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Username</dt>
                <dd className="truncate font-medium text-foreground">
                  @{profile.username}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-xs text-muted-foreground">Jabatan</dt>
                <dd className="truncate font-medium text-gold/90">
                  {profile.rank?.name ?? "Anggota"}
                </dd>
              </div>
            </dl>
            <p className="rounded-md border border-border/70 bg-background/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              Nama IC dan username terkunci agar anggota mudah dikenali.
              Hubungi Oyabun bila ada yang perlu dikoreksi.
            </p>
          </CardContent>
        </Card>

        <Card className="surface-panel border-gold/15">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <KeyRound className="size-4 text-gold" />
              Ganti kata sandi
            </CardTitle>
          </CardHeader>
          <CardContent>
            <PasswordForm />
          </CardContent>
        </Card>
      </div>

      {current.isOyabun ? <MfaCard enabled={mfaEnabled} /> : null}
    </div>
  );
}
