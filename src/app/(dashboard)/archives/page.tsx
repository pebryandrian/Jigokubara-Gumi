import type { Metadata } from "next";
import {
  Archive,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Info,
  Plus,
} from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { listArchiveDocuments } from "@/services/archives";
import { PageHeader } from "@/components/layout/page-header";
import { ArchiveActions } from "@/components/archives/archive-actions";
import { ArchiveUploadDialog } from "@/components/archives/archive-upload-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterForm } from "@/components/ui/filter-form";
import { formatDateTime, formatFileSize } from "@/lib/utils";
import { ARCHIVE_CATEGORIES, type ArchiveCategory } from "@/types";

export const metadata: Metadata = { title: "Arsip" };

interface ArchivesPageProps {
  searchParams: Promise<{ q?: string; kategori?: string }>;
}

const CATEGORY_TONE: Record<ArchiveCategory, string> = {
  Dokumen: "border-gold/35 bg-gold/10 text-gold",
  Peraturan: "border-status-approved/30 bg-status-approved/10 text-status-approved",
  Keuangan: "border-status-completed/30 bg-status-completed/10 text-status-completed",
  Lainnya: "border-border text-muted-foreground",
};

function fileIcon(mimeType: string | null, fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (mimeType?.startsWith("image/") || ["png", "jpg", "jpeg", "webp"].includes(extension)) {
    return FileImage;
  }
  if (["xls", "xlsx", "csv"].includes(extension)) return FileSpreadsheet;
  if (["zip", "rar", "7z"].includes(extension)) return FileArchive;
  return FileText;
}

export default async function ArchivesPage({ searchParams }: ArchivesPageProps) {
  await requirePermission("archives.manage");

  const params = await searchParams;
  const search = (params.q ?? "").trim();
  const category = ARCHIVE_CATEGORIES.includes(params.kategori as ArchiveCategory)
    ? (params.kategori as ArchiveCategory)
    : "all";

  const result = await listArchiveDocuments({ search, category });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Dokumen Organisasi"
        title="Arsip"
        description="Metadata dan berkas organisasi di bucket privat. Unduhan memakai tautan sementara yang berlaku satu jam."
        actions={
          <ArchiveUploadDialog
            trigger={
              <Button
                size="sm"
                className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
              >
                <Plus className="size-3.5" />
                Unggah dokumen
              </Button>
            }
          />
        }
      />

      <FilterForm
        action="/archives"
        resetHref="/archives"
        showReset={search !== "" || category !== "all"}
        fields={[
          {
            kind: "search",
            name: "q",
            label: "Cari arsip",
            placeholder: "Cari judul, keterangan, atau nama berkas…",
            defaultValue: search,
          },
          {
            kind: "select",
            name: "kategori",
            label: "Kategori",
            defaultValue: category,
            omit: ["all"],
            options: [
              { value: "all", label: "Semua kategori" },
              ...ARCHIVE_CATEGORIES.map((item) => ({
                value: item,
                label: item,
              })),
            ],
          },
        ]}
      />

      {result.error ? (
        <div
          className={
            result.needsSetup
              ? "flex items-start gap-3 rounded-lg border border-status-pending/30 bg-status-pending/8 px-4 py-3 text-xs leading-relaxed text-status-pending"
              : "rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
          }
        >
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : result.items.length === 0 ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            <EmptyState
              icon={Archive}
              title={
                search || category !== "all"
                  ? "Tidak ada dokumen yang cocok"
                  : "Arsip masih kosong"
              }
              description={
                search || category !== "all"
                  ? "Coba kata kunci atau kategori lain."
                  : "Unggah peraturan, dokumen internal, atau berkas keuangan agar tersimpan rapi."
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {result.items.map((document) => {
            const Icon = fileIcon(document.mime_type, document.file_name);

            return (
              <Card key={document.id} className="surface-panel border-gold/12">
                <CardContent className="flex h-full flex-col gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-gold/20 bg-gold/8 text-gold">
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs leading-snug font-semibold text-foreground">
                        {document.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[9px] ${CATEGORY_TONE[document.category]}`}
                        >
                          {document.category}
                        </Badge>
                        <span className="text-[9px] text-muted-foreground">
                          {formatFileSize(document.file_size)}
                        </span>
                      </div>
                    </div>
                    <ArchiveActions document={document} />
                  </div>

                  {document.description ? (
                    <p className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
                      {document.description}
                    </p>
                  ) : null}

                  <div className="mt-auto space-y-2 border-t border-border/60 pt-2.5">
                    <p className="truncate text-[10px] text-muted-foreground">
                      {document.file_name}
                    </p>
                    <p className="text-[9px] text-muted-foreground/80">
                      {document.uploader_name ?? "Pengelola"} ·{" "}
                      {formatDateTime(document.created_at)}
                    </p>

                    {document.file_url ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-7 w-full gap-1.5 border-gold/25 text-[10px] hover:border-gold/45"
                      >
                        <a
                          href={document.file_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download className="size-3" />
                          Buka berkas
                        </a>
                      </Button>
                    ) : (
                      <p className="rounded-md border border-dashed border-border px-2 py-1.5 text-center text-[10px] text-muted-foreground">
                        Tautan belum tersedia
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
