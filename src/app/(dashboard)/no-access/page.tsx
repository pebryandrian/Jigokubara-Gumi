import type { Metadata } from "next";
import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { PERMISSION_LABELS } from "@/constants/permissions";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { PermissionCode } from "@/types";

export const metadata: Metadata = {
  title: "Akses Ditolak",
};

interface NoAccessPageProps {
  searchParams: Promise<{ izin?: string }>;
}

export default async function NoAccessPage({ searchParams }: NoAccessPageProps) {
  await requireActiveMember();
  const params = await searchParams;
  const requested = params.izin;
  const label =
    requested && requested in PERMISSION_LABELS
      ? PERMISSION_LABELS[requested as PermissionCode]
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Kontrol Akses"
        title="Halaman ini tidak tersedia untuk akunmu"
        description="Akses rute diperiksa di server. Izin tambahan hanya dapat diberikan oleh Oyabun."
      />

      <EmptyState
        icon={LockKeyhole}
        title="Izin tidak mencukupi"
        description={
          label
            ? `Halaman ini memerlukan izin: ${label}. Hubungi Oyabun jika izin ini memang diperlukan untuk tugasmu.`
            : "Akunmu tidak memiliki izin yang diperlukan untuk membuka halaman ini. Hubungi Oyabun jika ini sebuah kekeliruan."
        }
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">Kembali ke dashboard</Link>
          </Button>
        }
      />
    </div>
  );
}