import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ExportDataset } from "@/services/export";

interface ExportButtonProps {
  dataset: ExportDataset;
  /** Filter yang ikut terbawa ke berkas, mis. status atau kategori. */
  params?: Record<string, string | number | undefined>;
  label?: string;
  className?: string;
}

function buildHref(
  dataset: ExportDataset,
  params: Record<string, string | number | undefined> = {}
) {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || value === "all") continue;
    search.set(key, String(value));
  }

  const query = search.toString();
  return query ? `/api/export/${dataset}?${query}` : `/api/export/${dataset}`;
}

/**
 * Tautan unduh CSV. Sengaja memakai <a> biasa, bukan <Link>:
 * route handler tidak ikut navigasi klien dan harus diunduh langsung
 * oleh browser.
 */
export function ExportButton({
  dataset,
  params,
  label = "Ekspor CSV",
  className,
}: ExportButtonProps) {
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className={`h-8 gap-1.5 border-gold/25 bg-background/30 text-xs hover:border-gold/45 ${className ?? ""}`}
    >
      <a href={buildHref(dataset, params)} download>
        <Download className="size-3.5 text-gold" />
        {label}
      </a>
    </Button>
  );
}
