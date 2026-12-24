"use client";

import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  EXPORT_FORMAT_LABELS,
  EXPORT_FORMATS,
  type ExportFormat,
} from "@/lib/export-format";
import type { ExportDataset } from "@/services/export";

interface ExportButtonProps {
  dataset: ExportDataset;
  /** Filter yang ikut terbawa ke berkas, mis. status atau kategori. */
  params?: Record<string, string | number | undefined>;
  label?: string;
  className?: string;
}

const FORMAT_ICONS = {
  csv: Table2,
  xlsx: FileSpreadsheet,
  pdf: FileText,
} as const;

function buildHref(
  dataset: ExportDataset,
  params: Record<string, string | number | undefined> = {},
  format: ExportFormat = "csv"
) {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || value === "all") continue;
    search.set(key, String(value));
  }

  if (format !== "csv") search.set("format", format);

  const query = search.toString();
  return query ? `/api/export/${dataset}?${query}` : `/api/export/${dataset}`;
}

/**
 * Tombol ekspor dengan pilihan format CSV, Excel, dan PDF. Sengaja memakai
 * <a> biasa, bukan <Link>: route handler tidak ikut navigasi klien dan harus
 * diunduh langsung oleh browser.
 */
export function ExportButton({
  dataset,
  params,
  label = "Ekspor",
  className,
}: ExportButtonProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={`h-8 gap-1.5 border-gold/25 bg-background/30 text-xs hover:border-gold/45 ${className ?? ""}`}
        >
          <Download className="size-4 text-gold" />
          {label}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>Unduh sebagai</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {EXPORT_FORMATS.map((format) => {
          const Icon = FORMAT_ICONS[format];
          return (
            <DropdownMenuItem key={format} asChild>
              <a
                href={buildHref(dataset, params, format)}
                download
                aria-label={`Unduh ${EXPORT_FORMAT_LABELS[format]} (.${format})`}
                className="gap-2"
              >
                <Icon className="text-gold" />
                <span>{EXPORT_FORMAT_LABELS[format]}</span>
                <span className="ml-auto text-[11px] text-muted-foreground">
                  .{format}
                </span>
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
