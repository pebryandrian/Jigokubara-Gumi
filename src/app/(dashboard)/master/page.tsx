import type { Metadata } from "next";
import { Database } from "lucide-react";
import { requireOyabun } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Master Data" };

export default async function MasterPage() {
  await requireOyabun();

  return (
    <ModulePlaceholder
      eyebrow="Administrasi"
      title="Master Data"
      description="Kategori, katalog, harga jual, harga deposit, daftar barang wajib setor, dan periode — hanya untuk Oyabun."
      icon={Database}
      features={[
        {
          title: "Katalog & harga",
          description:
            "Perubahan harga tidak mengubah snapshot transaksi lama.",
        },
        {
          title: "Aturan setoran",
          description:
            "Barang wajib, target jumlah, periode harian/mingguan, dan tenggat.",
        },
        {
          title: "Pengaturan umum",
          description:
            "Konfigurasi organisasi tersimpan sebagai key-value JSONB.",
        },
      ]}
      accessNote="Hanya Oyabun. Perubahan wajib tercatat di audit log."
    />
  );
}