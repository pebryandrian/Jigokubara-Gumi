import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Pendapatan" };

export default async function PayrollPage() {
  await requireActiveMember();

  return (
    <ModulePlaceholder
      eyebrow="Pendapatan Anggota"
      title="Pendapatan"
      description="Akumulasi nilai setoran terverifikasi yang belum dibayar, beserta riwayat pembayaran."
      icon={ReceiptText}
      features={[
        {
          title: "Saldo belum dibayar",
          description:
            "Nilai setoran memakai harga setor sebagai snapshot saat setoran dibuat.",
        },
        {
          title: "Pembayaran tercatat",
          description:
            "Tanggal, pelaku, nominal, dan catatan pembayaran disimpan permanen.",
        },
        {
          title: "Setoran terkunci",
          description:
            "Setoran yang sudah dibayar tidak dapat diubah tanpa mekanisme koreksi berizin.",
        },
      ]}
      accessNote="Anggota melihat pendapatannya sendiri; rekap semua anggota memerlukan izin payroll.pay."
    />
  );
}