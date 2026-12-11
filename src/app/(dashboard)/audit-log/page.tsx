import type { Metadata } from "next";
import { ScrollText } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { parseDateParam } from "@/lib/dates";
import { getActivityLogs } from "@/services/audit";
import { formatDateTime } from "@/lib/utils";
import { getActivityActionLabel, ACTIVITY_ACTION_LABELS } from "@/constants/audit";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ExportButton } from "@/components/ui/export-button";
import { FilterForm } from "@/components/ui/filter-form";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const metadata: Metadata = { title: "Audit Log" };

/** Entitas yang saat ini menulis ke `activity_logs`. */
const ENTITY_OPTIONS: { value: string; label: string }[] = [
  { value: "profiles", label: "Anggota" },
  { value: "categories", label: "Kategori" },
  { value: "items", label: "Barang" },
  { value: "stock_movements", label: "Stok" },
  { value: "orders", label: "Withdraw" },
  { value: "treasury_transactions", label: "Transaksi" },
  { value: "deposit_rules", label: "Aturan setoran" },
  { value: "deposits", label: "Setoran" },
  { value: "payrolls", label: "Payroll" },
  { value: "crafting_recipes", label: "Resep crafting" },
  { value: "crafting_requests", label: "Permintaan crafting" },
  { value: "announcements", label: "Pengumuman" },
  { value: "archive_documents", label: "Arsip" },
  { value: "organization_settings", label: "Pengaturan" },
];

const ACTION_OPTIONS: { value: string; label: string }[] = Object.entries(
  ACTIVITY_ACTION_LABELS
).map(([value, label]) => ({ value, label }));

function formatJsonFull(value: Record<string, unknown> | null) {
  if (!value) return "—";
  return JSON.stringify(value, null, 2);
}

interface AuditLogPageProps {
  searchParams: Promise<{
    aksi?: string;
    entitas?: string;
    dari?: string;
    sampai?: string;
    page?: string;
  }>;
}

function buildUrl(params: {
  aksi?: string;
  entitas?: string;
  dari?: string;
  sampai?: string;
  page?: number;
}) {
  const search = new URLSearchParams();
  if (params.aksi) search.set("aksi", params.aksi);
  if (params.entitas) search.set("entitas", params.entitas);
  if (params.dari) search.set("dari", params.dari);
  if (params.sampai) search.set("sampai", params.sampai);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  const query = search.toString();
  return query ? `/audit-log?${query}` : "/audit-log";
}

export default async function AuditLogPage({ searchParams }: AuditLogPageProps) {
  await requirePermission("audit.read");

  const params = await searchParams;
  const page = Number.parseInt(params.page ?? "1", 10) || 1;

  const aksi = ACTION_OPTIONS.some((option) => option.value === params.aksi)
    ? params.aksi
    : undefined;
  const entitas = ENTITY_OPTIONS.some((option) => option.value === params.entitas)
    ? params.entitas
    : undefined;
  const dari = parseDateParam(params.dari);
  const sampai = parseDateParam(params.sampai);

  const result = await getActivityLogs(page, {
    action: aksi,
    entity: entitas,
    from: dari,
    to: sampai,
  });

  const hasFilters = Boolean(aksi || entitas || dari || sampai);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Kontrol & Kepatuhan"
        title="Audit Log"
        description="Riwayat tindakan penting, tidak dapat diubah atau dihapus."
        actions={
          <ExportButton
            dataset="audit"
            params={{ aksi, entitas, dari, sampai }}
            label="Ekspor audit"
          />
        }
      />

      <Card className="surface-panel border-gold/15">
        <CardContent className="space-y-4">
          <FilterForm
            action="/audit-log"
            resetHref="/audit-log"
            showReset={hasFilters}
            fields={[
              {
                kind: "select",
                name: "aksi",
                label: "Filter aksi",
                defaultValue: aksi ?? "",
                omit: [""],
                options: [
                  { value: "", label: "Semua aksi" },
                  ...ACTION_OPTIONS,
                ],
              },
              {
                kind: "select",
                name: "entitas",
                label: "Filter entitas",
                defaultValue: entitas ?? "",
                omit: [""],
                options: [
                  { value: "", label: "Semua entitas" },
                  ...ENTITY_OPTIONS,
                ],
              },
              {
                kind: "date",
                name: "dari",
                label: "Tanggal mulai",
                defaultValue: dari ?? "",
              },
              {
                kind: "date",
                name: "sampai",
                label: "Tanggal akhir",
                defaultValue: sampai ?? "",
              },
            ]}
          />

          {result.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {result.error}
            </div>
          ) : result.items.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={
                hasFilters
                  ? "Tidak ada catatan yang cocok"
                  : "Belum ada catatan audit"
              }
              description={
                hasFilters ? "Coba ubah filter." : undefined
              }
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border/70 hover:bg-transparent">
                      <TableHead className="min-w-[140px]">Waktu</TableHead>
                      <TableHead className="min-w-[140px]">Pelaku</TableHead>
                      <TableHead className="min-w-[150px]">Aksi</TableHead>
                      <TableHead className="min-w-[120px]">Entitas</TableHead>
                      <TableHead className="min-w-[220px]">Perubahan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.items.map((log) => (
                      <TableRow key={log.id} className="border-border/50 align-top">
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(log.created_at)}
                        </TableCell>
                        <TableCell>
                          <div className="text-xs font-medium text-foreground">
                            {log.actor?.ic_name ??
                              (log.actor_id
                                ? "Pengguna nonaktif"
                                : "Sistem / Bootstrap")}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            {log.actor ? `@${log.actor.username}` : "Tanpa sesi pengguna"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className="border-gold/25 bg-gold/5 text-[10px] text-gold"
                          >
                            {getActivityActionLabel(log.action)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <div className="text-xs text-foreground">{log.entity}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {log.entity_id ? `${log.entity_id.slice(0, 8)}…` : "—"}
                          </div>
                        </TableCell>
                        <TableCell>
                          <details className="group">
                            <summary className="cursor-pointer text-[11px] text-gold/90 underline-offset-4 hover:underline">
                              Lihat perubahan
                            </summary>
                            <div className="mt-2 space-y-2">
                              <div>
                                <p className="mb-0.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                                  Sebelum
                                </p>
                                <pre className="max-h-32 overflow-auto rounded-sm border border-border/60 bg-background/50 p-2 text-[10px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                  {formatJsonFull(log.before)}
                                </pre>
                              </div>
                              <div>
                                <p className="mb-0.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                                  Sesudah
                                </p>
                                <pre className="max-h-32 overflow-auto rounded-sm border border-border/60 bg-background/50 p-2 text-[10px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                  {formatJsonFull(log.after)}
                                </pre>
                              </div>
                            </div>
                          </details>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-3 md:hidden">
                {result.items.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-lg border border-border/70 bg-background/25 p-3.5"
                  >
                    <div className="mb-2 flex items-start justify-between gap-3">
                      <Badge
                        variant="outline"
                        className="border-gold/25 bg-gold/5 text-[10px] text-gold"
                      >
                        {getActivityActionLabel(log.action)}
                      </Badge>
                      <time className="shrink-0 text-[10px] text-muted-foreground">
                        {formatDateTime(log.created_at)}
                      </time>
                    </div>
                    <p className="text-xs font-medium text-foreground">
                      {log.actor?.ic_name ??
                        (log.actor_id ? "Pengguna nonaktif" : "Sistem / Bootstrap")}
                      {log.actor ? (
                        <span className="ml-1 font-normal text-muted-foreground">
                          @{log.actor.username}
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {log.entity}
                      {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}…` : ""}
                    </p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11px] text-gold/90">
                        Lihat perubahan
                      </summary>
                      <pre className="mt-1.5 max-h-40 overflow-auto rounded-sm border border-border/60 bg-background/50 p-2 text-[9px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                        {formatJsonFull(log.after)}
                      </pre>
                    </details>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-muted-foreground">
                  Total{" "}
                  <span className="tnum font-medium text-foreground">
                    {result.total}
                  </span>{" "}
                  catatan · hanya baca
                </p>
                <Pagination
                  page={result.page}
                  totalPages={result.totalPages}
                  makeHref={(target) =>
                    buildUrl({ aksi, entitas, dari, sampai, page: target })
                  }
                  label="catatan"
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
