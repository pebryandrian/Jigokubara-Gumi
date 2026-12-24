import type { Metadata } from "next";
import { BellRing, Megaphone, Pin, Plus, Info } from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listAnnouncements } from "@/services/announcements";
import { PageHeader } from "@/components/layout/page-header";
import { AnnouncementActions } from "@/components/announcements/announcement-actions";
import { AnnouncementFormDialog } from "@/components/announcements/announcement-form-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterForm } from "@/components/ui/filter-form";
import { formatDateTime } from "@/lib/utils";
import { staggerStyle } from "@/lib/stagger";

export const metadata: Metadata = { title: "Pengumuman" };

interface AnnouncementsPageProps {
  searchParams: Promise<{ q?: string }>;
}

export default async function AnnouncementsPage({
  searchParams,
}: AnnouncementsPageProps) {
  const current = await requireActiveMember();
  const params = await searchParams;
  const search = (params.q ?? "").trim();

  const canManage =
    current.isOyabun ||
    current.permissions.includes("announcements.manage");

  const result = await listAnnouncements({ search });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Informasi Internal"
        title="Pengumuman"
        description="Informasi resmi organisasi."
        actions={
          canManage ? (
            <AnnouncementFormDialog
              trigger={
                <Button
                  size="sm"
                  className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                >
                  <Plus className="size-4" />
                  Pengumuman baru
                </Button>
              }
            />
          ) : null
        }
      />

      <FilterForm
        action="/announcements"
        resetHref="/announcements"
        showReset={search !== ""}
        fields={[
          {
            kind: "search",
            name: "q",
            label: "Cari pengumuman",
            placeholder: "Cari judul atau isi pengumuman…",
            defaultValue: search,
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
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : result.items.length === 0 ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            <EmptyState
              icon={Megaphone}
              title={
                search
                  ? "Tidak ada pengumuman yang cocok"
                  : "Belum ada pengumuman"
              }
              description={
                search ? "Coba kata kunci lain." : undefined
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {result.items.map((announcement, index) => (
            <Card
              key={announcement.id}
              style={staggerStyle(index)}
              className={`surface-panel hover-lift stagger-item ${
                announcement.is_pinned ? "border-gold/40" : "border-gold/12"
              }`}
            >
              <CardContent className="space-y-2.5 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {announcement.is_pinned ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-gold/45 bg-gold/12 px-2 py-0.5 text-xs text-gold"
                        >
                          <Pin className="size-2.5" />
                          Disematkan
                        </Badge>
                      ) : null}
                      {announcement.is_popup ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-gold/35 bg-gold/8 px-2 py-0.5 text-xs text-gold"
                        >
                          <BellRing className="size-2.5" />
                          Popup
                        </Badge>
                      ) : null}
                      <h2 className="text-sm font-semibold text-foreground sm:text-base">
                        {announcement.title}
                      </h2>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {announcement.author_name ?? "Pengelola"}
                      {" · "}
                      {formatDateTime(announcement.published_at)}
                      {announcement.updated_at !== announcement.created_at
                        ? " · diperbarui"
                        : ""}
                    </p>
                  </div>

                  {canManage ? (
                    <AnnouncementActions announcement={announcement} />
                  ) : null}
                </div>

                <p className="text-xs leading-relaxed whitespace-pre-line text-foreground">
                  {announcement.body}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
