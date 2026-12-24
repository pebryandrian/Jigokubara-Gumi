import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  BadgeCheck,
  Clock3,
  Database,
  Info,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { requireOyabun } from "@/lib/permissions";
import { getOrganizationSettings } from "@/services/settings";
import { countProfilesByStatus } from "@/services/profiles";
import { getCatalogSummary } from "@/services/inventory";
import { listDepositRules } from "@/services/deposits";
import { PageHeader } from "@/components/layout/page-header";
import { SettingsForm } from "@/components/settings/settings-form";
import { DiscordTestButton } from "@/components/settings/discord-test-button";
import { isDiscordNotificationConfigured } from "@/lib/discord";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Pengaturan" };

const SYSTEM_INFO = [
  { label: "Zona waktu", value: "Asia/Jakarta (WIB)" },
  { label: "Jenis uang", value: "Uang Putih & Uang Merah" },
  { label: "Rank sistem", value: "Oyabun, Waka, Aniki" },
];

export default async function SettingsPage() {
  const current = await requireOyabun();

  const [settingsResult, activeCount, pendingCount, catalog, rules] =
    await Promise.all([
      getOrganizationSettings(),
      countProfilesByStatus("active"),
      countProfilesByStatus("pending"),
      getCatalogSummary(),
      listDepositRules({ includeInactive: true }),
    ]);

  const { settings, updatedAt, updatedBy, error } = settingsResult;
  const discordConfigured = isDiscordNotificationConfigured();

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administrasi"
        title="Pengaturan"
        description="Identitas organisasi di seluruh antarmuka."
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-xs text-gold"
          >
            <ShieldCheck className="size-3.5" />
            Khusus Oyabun
          </Badge>
        }
      />

      {error ? (
        <div className="flex items-start gap-3 rounded-lg border border-status-pending/30 bg-status-pending/8 px-4 py-3 text-xs leading-relaxed text-status-pending">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <Card className="surface-panel border-gold/15">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                <Settings2 className="size-4 text-gold" />
              </span>
              <div>
                <CardTitle className="text-sm">Identitas organisasi</CardTitle>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <SettingsForm settings={settings} />

            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
              <Clock3 className="mt-0.5 size-3 shrink-0" />
              {updatedAt
                ? `Terakhir diubah ${formatDateTime(updatedAt)}`
                : "Belum pernah diubah sejak data awal."}
              {updatedBy && updatedBy === current.profile.id
                ? " olehmu."
                : updatedBy
                  ? " oleh Oyabun lain."
                  : ""}
            </p>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="surface-panel border-gold/15">
            <CardHeader>
              <CardTitle className="text-sm">Ringkasan data</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {[
                {
                  label: "Anggota aktif",
                  value: activeCount ?? 0,
                  href: "/organization",
                },
                {
                  label: "Pendaftaran menunggu",
                  value: pendingCount ?? 0,
                  href: "/organization",
                },
                {
                  label: "Barang aktif",
                  value: catalog.totalItems,
                  href: "/kelola",
                },
                {
                  label: "Aturan setoran",
                  value: rules.items.length,
                  href: "/master?tab=setoran",
                },
              ].map((row) => (
                <Link
                  key={row.label}
                  href={row.href}
                  className="flex items-center justify-between rounded-md border border-border bg-background/40 px-3 py-2 transition-colors hover:border-gold/35"
                >
                  <span className="text-xs text-muted-foreground">
                    {row.label}
                  </span>
                  <span className="tnum text-sm font-semibold text-foreground">
                    {row.value}
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>

          <Card className="surface-panel border-gold/15">
            <CardHeader>
              <CardTitle className="text-sm">Pengaturan sistem</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {SYSTEM_INFO.map((row) => (
                <div key={row.label} className="space-y-0.5">
                  <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                    {row.label}
                  </p>
                  <p className="text-xs font-medium text-foreground">
                    {row.value}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="surface-panel border-gold/15">
            <CardHeader>
              <CardTitle className="text-sm">Notifikasi Discord</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  Antrean baru, keputusan, pengumuman, pendaftar
                </span>
                <Badge
                  variant="outline"
                  className={
                    discordConfigured
                      ? "border-status-approved/35 bg-status-approved/12 text-status-approved"
                      : "border-border text-muted-foreground"
                  }
                >
                  {discordConfigured ? "Aktif" : "Belum diatur"}
                </Badge>
              </div>
              <DiscordTestButton disabled={!discordConfigured} />
            </CardContent>
          </Card>

          <Card className="surface-panel border-gold/15">
            <CardContent className="space-y-2 p-4">
              <p className="text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
                Pintasan pengelola
              </p>
              {[
                { href: "/master", label: "Master Data", icon: Database },
                {
                  href: "/audit-log",
                  label: "Audit Log",
                  icon: BadgeCheck,
                },
              ].map((link) => (
                <Button
                  key={link.href}
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-8 w-full justify-between border-gold/25 text-xs hover:border-gold/45"
                >
                  <Link href={link.href}>
                    <span className="flex items-center gap-1.5">
                      <link.icon className="size-4 text-gold" />
                      {link.label}
                    </span>
                    <ArrowUpRight className="size-3.5" />
                  </Link>
                </Button>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
