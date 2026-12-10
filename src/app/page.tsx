import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: { absolute: "Jigokubara-Gumi — Buku Catatan Resmi" },
  description:
    "Brankas uang, brankas barang, order, setoran, dan pendapatan organisasi Jigokubara-Gumi untuk server FiveM Kotakita — tercatat, transparan, dan dapat diaudit.",
  openGraph: {
    title: "Jigokubara-Gumi — Buku Catatan Resmi",
    description:
      "Sistem administrasi internal organisasi Jigokubara-Gumi untuk server FiveM Kotakita.",
    type: "website",
  },
};

export default function HomePage() {
  return <LandingPage />;
}
