import type { Metadata } from "next";
import { BadgeCheck } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Verifikasi Setoran" };

export default async function DepositReviewPage() {
  await requirePermission("deposits.review");

  return (
    <ModulePlaceholder
      eyebrow="Verifikasi"
      title="Verifikasi Setoran"
      description="Pastikan barang benar-benar diterima di brankas game sebelum menyetujui setoran anggota."
      icon={BadgeCheck}
      features={[
        {
          title: "Verifikasi atomik",
          description:
            "Persetujuan menambah stok brankas dan pendapatan anggota dalam satu transaksi.",
        },
        {
          title: "Alasan penolakan wajib",
          description:
            "Setoran yang ditolak harus disertai alasan yang jelas.",
        },
        {
          title: "Larangan self-verify",
          description:
            "Anggota tidak dapat memverifikasi setoran miliknya sendiri.",
        },
      ]}
      accessNote="Memerlukan izin deposits.review. Verifikasi diperiksa ulang di database."
    />
  );
}