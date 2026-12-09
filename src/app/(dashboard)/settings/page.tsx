import type { Metadata } from "next";
import { Settings2 } from "lucide-react";
import { requireOyabun } from "@/lib/permissions";
import { ModulePlaceholder } from "@/components/layout/module-placeholder";

export const metadata: Metadata = { title: "Pengaturan" };

export default async function SettingsPage() {
  await requireOyabun();

  return (
    <ModulePlaceholder
      eyebrow="Administrasi"
      title="Pengaturan"
      description="Nama organisasi, logo, preferensi, dan konfigurasi umum Jigokubara-Gumi."
      icon={Settings2}
      features={[
        {
          title: "Identitas organisasi",
          description:
            "Nama organisasi tersimpan pada organization_settings dengan kunci org_name.",
        },
        {
          title: "Konfigurasi JSONB",
          description:
            "Preferensi umum dapat dikembangkan tanpa migrasi baru.",
        },
        {
          title: "Khusus Oyabun",
          description:
            "Setiap perubahan pengaturan dicatat ke activity_logs.",
        },
      ]}
      accessNote="Hanya Oyabun. Rute diperiksa di server dan RLS melindungi pembacaan langsung."
    />
  );
}