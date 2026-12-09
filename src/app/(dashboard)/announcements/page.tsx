import type { Metadata } from "next";
import { Megaphone } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Pengumuman" };

export default async function AnnouncementsPage() {
  await requireActiveMember();

  return (
    <ModulePlaceholder
      eyebrow="Informasi Internal"
      title="Pengumuman"
      description="Informasi resmi organisasi yang dibuat pengelola dan dibaca seluruh anggota aktif."
      icon={Megaphone}
      features={[
        {
          title: "Dibuat pengelola",
          description:
            "Hanya pemegang izin announcements.manage yang dapat membuat pengumuman.",
        },
        {
          title: "Terbaru di dashboard",
          description:
            "Pengumuman terbaru akan tampil sebagai widget di dashboard.",
        },
        {
          title: "Riwayat permanen",
          description:
            "Pengumuman lama tetap dapat dibaca sebagai arsip informasi.",
        },
      ]}
      accessNote="Semua anggota aktif dapat membaca; pembuatan memerlukan announcements.manage."
    />
  );
}