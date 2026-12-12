import type { Metadata } from "next";
import Link from "next/link";
import {
  ClipboardCheck,
  Clock3,
  Handshake,
  History,
  Package,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import {
  listBusinessItems,
  listMyBusinessDeals,
} from "@/services/business";
import { getTreasuryOverview } from "@/services/treasury";
import { PageHeader } from "@/components/layout/page-header";
import { BusinessForm } from "@/components/business/business-form";
import { BusinessHistory } from "@/components/business/business-history";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Bisnis" };

type Tab = "ajukan" | "riwayat";

const TABS: { value: Tab; label: string; icon: typeof Handshake }[] = [
  { value: "ajukan", label: "Ajukan", icon: Handshake },
  { value: "riwayat", label: "Riwayat", icon: History },
];

interface BisnisPageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function BisnisPage({ searchParams }: BisnisPageProps) {
  const current = await requireActiveMember();
  const params = await searchParams;

  const canReview =
    current.isOyabun || current.permissions.includes("orders.review");

  const requested = params.tab ?? "";
  const tab: Tab = TABS.some((item) => item.value === requested)
    ? (requested as Tab)
    : "ajukan";

  const [catalog, myDeals, treasury] = await Promise.all([
    listBusinessItems(),
    listMyBusinessDeals({ limit: 50 }),
    getTreasuryOverview(),
  ]);

  const balances = {
    putih:
      treasury.accounts.find((account) => account.code === "putih")?.balance ?? 0,
    merah:
      treasury.accounts.find((account) => account.code === "merah")?.balance ?? 0,
  };

  const pendingCount = myDeals.items.filter(
    (deal) => deal.status === "menunggu"
  ).length;
  const setupNeeded = Boolean(
    myDeals.error && /apply_all|belum aktif/i.test(myDeals.error)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Bisnis Antar Kelompok"
        title="Bisnis"
        description="Tukar paketan, perlengkapan Prepare, dan Attachment dengan kelompok lain."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-xs text-status-pending"
              >
                <Clock3 className="size-3.5" />
                {pendingCount} menunggu verifikasi
              </Badge>
            ) : null}
            {canReview ? (
              <Button
                asChild
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-xs"
              >
                <Link href="/persetujuan?tab=bisnis">
                  <ClipboardCheck className="size-4 text-gold" />
                  Tinjau Bisnis
                </Link>
              </Button>
            ) : null}
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
            >
              <Link href="/brankas">
                <Package className="size-4 text-gold" />
                Lihat Brankas
              </Link>
            </Button>
          </div>
        }
      />

      {setupNeeded ? (
        <div className="rounded-lg border border-status-pending/35 bg-status-pending/10 px-4 py-3 text-sm text-status-pending">
          Fitur Bisnis belum aktif di database. Jalankan{" "}
          <span className="font-mono">supabase/apply_all.sql</span> di SQL
          Editor Supabase, lalu muat ulang halaman ini.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {TABS.map((item) => (
          <Link
            key={item.value}
            href={
              item.value === "ajukan" ? "/bisnis" : `/bisnis?tab=${item.value}`
            }
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === item.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="size-4" />
            {item.label}
            {item.value === "riwayat" && myDeals.items.length > 0 ? (
              <span className="tnum rounded-full border border-border/70 px-1.5 py-0.5 text-xs text-muted-foreground">
                {myDeals.items.length}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      {tab === "ajukan" ? (
        catalog.error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
            {catalog.error}
          </div>
        ) : (
          <Card className="surface-panel border-gold/15">
            <CardContent>
              <BusinessForm items={catalog.items} balances={balances} />
            </CardContent>
          </Card>
        )
      ) : null}

      {tab === "riwayat" ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            {myDeals.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                {myDeals.error}
              </div>
            ) : (
              <BusinessHistory deals={myDeals.items} />
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
