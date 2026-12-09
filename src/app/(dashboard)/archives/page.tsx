import type { Metadata } from "next";
import { Archive } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Arsip" };

export default async function ArchivesPage() {
  await requirePermission("archives.manage");

  return (
    <ModulePlaceholder
      eyebrow="Dokumen Organisasi"
      title="Arsip"
      description="Metadata dokumen dan berkas organisasi pada bucket privat dengan signed URL berbatas waktu."
      icon={Archive}
      features={[
        {
          title: "Bucket privat",
          description:
            "Berkas tidak dapat diakses publik; tautan dibuat sementara (signed URL).",
        },
        {
          title: "Metadata lengkap",
          description:
            "Nama dokumen, kategori, pengunggah, dan waktu unggah tercatat.",
        },
        {
          title: "Akses terbatas",
          description:
            "Hanya pemegang izin arsip yang dapat mengunduh dokumen.",
        },
      ]}
      accessNote="Memerlukan izin archives.manage; Oyabun selalu memiliki akses."
    />
  );
}