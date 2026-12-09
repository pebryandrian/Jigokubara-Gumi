import type { Metadata } from "next";
import { ArrowLeftRight } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Transaksi" };

export default async function TransactionsPage() {
  await requirePermission("treasury.read");

  return (
    <ModulePlaceholder
      eyebrow="Buku Besar"
      title="Transaksi"
      description="Seluruh pemasukan, pengeluaran, setoran, dan penarikan lintas akun dalam satu daftar yang dapat difilter."
      icon={ArrowLeftRight}
      features={[
        {
          title: "Status terpadu",
          description:
            "Menunggu, Disetujui, Ditolak, dan Selesai dengan warna yang konsisten.",
        },
        {
          title: "Filter lengkap",
          description:
            "Akun uang, jenis, status, rentang tanggal, dan pembuat transaksi.",
        },
        {
          title: "Jejak audit",
          description:
            "Setiap perubahan saldo tercatat dan tidak dapat diubah sembarangan.",
        },
      ]}
      accessNote="Memerlukan izin treasury.read. Pencatatan transaksi memerlukan treasury.write."
    />
  );
}