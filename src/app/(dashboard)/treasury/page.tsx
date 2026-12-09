import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Brankas Uang" };

export default async function TreasuryPage() {
  await requirePermission("treasury.read");

  return (
    <ModulePlaceholder
      title="Brankas Uang"
      description="Dua akun saldo terpisah — Uang Putih dan Uang Merah — beserta riwayat dan laporan masing-masing."
      icon={Wallet}
      features={[
        {
          title: "Uang Putih & Uang Merah",
          description:
            "Saldo terpisah; transaksi satu akun tidak boleh mengubah akun lainnya.",
        },
        {
          title: "Penarikan oleh Oyabun",
          description:
            "Penarikan berstatus Menunggu dan saldo berkurang hanya saat disetujui.",
        },
        {
          title: "Riwayat & filter",
          description:
            "Saring berdasarkan akun, jenis, status, tanggal, dan pembuat.",
        },
      ]}
      accessNote="Hanya anggota dengan izin treasury.read (Oyabun selalu memiliki akses)."
    />
  );
}