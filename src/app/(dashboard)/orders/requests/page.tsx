import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Permintaan Order" };

export default async function OrderRequestsPage() {
  await requirePermission("orders.review");

  return (
    <ModulePlaceholder
      eyebrow="Peninjauan Order"
      title="Permintaan Order"
      description="Tinjau permintaan anggota, lakukan ACC dengan pengurangan stok, atau tolak dengan alasan wajib."
      icon={ClipboardList}
      features={[
        {
          title: "ACC atomik",
          description:
            "Stok cadangan dikonversi menjadi pengurangan stok dalam satu transaksi database.",
        },
        {
          title: "Tolak dengan alasan",
          description:
            "Penolakan wajib beralasan; stok cadangan dikembalikan secara otomatis.",
        },
        {
          title: "Larangan self-approval",
          description:
            "Pembuat order tidak dapat menyetujui atau menolak ordernya sendiri.",
        },
      ]}
      accessNote="Memerlukan izin orders.review. Aksi sensitif tetap diperiksa di RPC database."
    />
  );
}