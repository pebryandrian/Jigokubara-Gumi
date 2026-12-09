import type { Metadata } from "next";
import { HandCoins } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Setoran Wajib" };

export default async function DepositsPage() {
  await requireActiveMember();

  return (
    <ModulePlaceholder
      eyebrow="Kewajiban Anggota"
      title="Setoran Wajib"
      description="Laporkan barang wajib yang telah diserahkan dan pantau progres periode harian atau mingguan."
      icon={HandCoins}
      features={[
        {
          title: "Progres periode",
          description:
            "Target, tenggat, dan status Terlambat/Kurang ditampilkan sebagai progress bar.",
        },
        {
          title: "Menunggu verifikasi",
          description:
            "Setoran baru menambah stok dan pendapatan setelah diverifikasi pengelola.",
        },
        {
          title: "Tanpa denda otomatis",
          description:
            "Keterlambatan dicatat sebagai penanda, bukan potongan saldo otomatis.",
        },
      ]}
      accessNote="Semua anggota aktif dapat mengirim setoran dan melihat progresnya sendiri."
    />
  );
}