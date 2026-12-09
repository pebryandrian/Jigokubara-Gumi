import type { Metadata } from "next";
import { ShoppingBag } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Order Saya" };

export default async function OrdersPage() {
  await requireActiveMember();

  return (
    <ModulePlaceholder
      eyebrow="Permintaan Barang"
      title="Order Saya"
      description="Ajukan permintaan barang dan pantau status order milikmu, dari Menunggu hingga Selesai."
      icon={ShoppingBag}
      features={[
        {
          title: "Keranjang & reservasi",
          description:
            "Stok diminta dicadangkan saat order diajukan agar tidak terpesan ganda.",
        },
        {
          title: "Status transparan",
          description:
            "Menunggu, Disetujui, Ditolak, atau Selesai — lengkap dengan alasannya.",
        },
        {
          title: "Riwayat pribadi",
          description:
            "Semua order milikmu tersimpan sebagai catatan yang dapat diaudit.",
        },
      ]}
      accessNote="Semua anggota aktif dapat membuat dan melihat order miliknya sendiri."
    />
  );
}