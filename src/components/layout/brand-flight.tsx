"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { BRAND_ROUTES } from "@/components/layout/brand-routes";

/**
 * Pembungkus ringan untuk animasi identitas terbang.
 *
 * Pustaka animasi (`motion`) dan seluruh kode pengukuran hanya dimuat di rute
 * yang benar-benar menjalankan penerbangan (beranda dan halaman akses). Di
 * dasbor komponen ini tidak merender apa pun dan tidak mengunduh modul berat.
 */
const BrandFlightImpl = dynamic(
  () => import("@/components/layout/brand-flight-impl").then((m) => m.BrandFlight),
  { ssr: false }
);

export function BrandFlight() {
  const pathname = usePathname();

  if (!BRAND_ROUTES.has(pathname)) return null;

  return <BrandFlightImpl />;
}
