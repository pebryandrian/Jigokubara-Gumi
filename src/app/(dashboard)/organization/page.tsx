import type { Metadata } from "next";
import Link from "next/link";
import {
  Clock3,
  Search,
  ShieldAlert,
  UserRound,
  Users,
} from "lucide-react";
import {
  requireAnyPermission,
  getAssignableRanks,
} from "@/lib/permissions";
import {
  countProfilesByStatus,
  listActiveDirectory,
  listProfiles,
} from "@/services/profiles";
import { formatDateTime, getInitials } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { PendingMemberActions } from "@/components/organization/pending-member-actions";
import { MemberActions } from "@/components/organization/member-actions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { MemberStatus } from "@/types";

export const metadata: Metadata = { title: "Organisasi" };

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "active", label: "Aktif" },
  { value: "suspended", label: "Ditangguhkan" },
  { value: "rejected", label: "Ditolak" },
  { value: "pending", label: "Menunggu" },
  { value: "all", label: "Semua status" },
];

interface OrganizationPageProps {
  searchParams: Promise<{
    tab?: string;
    q?: string;
    status?: string;
    page?: string;
  }>;
}

function buildUrl(params: {
  tab: string;
  q?: string;
  status?: string;
  page?: number;
}) {
  const search = new URLSearchParams();
  search.set("tab", params.tab);
  if (params.q) search.set("q", params.q);
  if (params.tab === "members" && params.status) {
    search.set("status", params.status);
  }
  if (params.page && params.page > 1) {
    search.set("page", String(params.page));
  }
  return `/organization?${search.toString()}`;
}

export default async function OrganizationPage({
  searchParams,
}: OrganizationPageProps) {
  const current = await requireAnyPermission(["members.manage"]);
  const params = await searchParams;

  const tab = params.tab === "members" ? "members" : "pending";
  const q = params.q?.trim() ?? "";
  const statusFilter = STATUS_FILTERS.some((item) => item.value === params.status)
    ? (params.status as string)
    : "active";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const [pendingCount, activeCount, ranks] = await Promise.all([
    current.isOyabun ? countProfilesByStatus("pending") : Promise.resolve(0),
    countProfilesByStatus("active"),
    getAssignableRanks(),
  ]);

  let result: Awaited<ReturnType<typeof listProfiles>>;

  if (!current.isOyabun) {
    result =
      tab === "members"
        ? await listActiveDirectory({ search: q, page, perPage: 10 })
        : {
            items: [],
            total: 0,
            page,
            perPage: 10,
            totalPages: 1,
          };
  } else if (tab === "pending") {
    result = await listProfiles({
      status: "pending",
      search: q,
      page,
      perPage: 10,
      oldestFirst: true,
    });
  } else {
    result = await listProfiles({
      status: (statusFilter === "all"
        ? "all"
        : statusFilter) as MemberStatus | "all",
      search: q,
      page,
      perPage: 10,
    });
  }

  const hasFilters =
    Boolean(q) ||
    (tab === "members" && current.isOyabun && statusFilter !== "active");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Manajemen Anggota"
        title="Organisasi"
        description="Tinjau pendaftaran baru, tetapkan jabatan, dan kelola status anggota. Hanya Oyabun yang dapat melakukan perubahan."
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] text-gold"
          >
            <Users className="size-3" />
            {activeCount} anggota aktif
          </Badge>
        }
      />

      {!current.isOyabun ? (
        <div className="flex items-start gap-3 rounded-lg border border-status-pending/25 bg-status-pending/8 px-4 py-3">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-status-pending" />
          <div>
            <p className="text-sm font-medium text-foreground">Mode baca saja</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Akunmu memiliki izin melihat manajemen anggota, tetapi persetujuan
              dan perubahan jabatan/status hanya dapat dilakukan Oyabun. RPC
              database tetap menolak percobaan langsung.
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        <Link
          href={buildUrl({ tab: "pending" })}
          className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
            tab === "pending"
              ? "border-gold text-gold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Clock3 className="size-3.5" />
          Pendaftaran Menunggu
          {pendingCount > 0 ? (
            <span className="tnum rounded-full border border-status-pending/30 bg-status-pending/10 px-1.5 py-0.5 text-[10px] text-status-pending">
              {pendingCount}
            </span>
          ) : null}
        </Link>
        <Link
          href={buildUrl({ tab: "members" })}
          className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
            tab === "members"
              ? "border-gold text-gold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Users className="size-3.5" />
          Anggota
        </Link>
      </div>

      <Card className="surface-panel border-gold/15">
        <CardContent className="space-y-4">
          <form
            method="get"
            action="/organization"
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <input type="hidden" name="tab" value={tab} />
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                defaultValue={q}
                placeholder="Cari nama IC atau username…"
                className="h-9 pl-9"
                aria-label="Cari anggota"
              />
            </div>
            {tab === "members" && current.isOyabun ? (
              <select
                name="status"
                defaultValue={statusFilter}
                aria-label="Filter status"
                className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                {STATUS_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : null}
            <Button type="submit" variant="outline" size="sm" className="h-9">
              Terapkan
            </Button>
            {hasFilters ? (
              <Button asChild variant="ghost" size="sm" className="h-9 text-muted-foreground">
                <Link href={buildUrl({ tab })}>Reset</Link>
              </Button>
            ) : null}
          </form>

          {result.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {result.error}
            </div>
          ) : result.items.length === 0 ? (
            <EmptyState
              icon={tab === "pending" ? Clock3 : UserRound}
              title={
                tab === "pending"
                  ? q
                    ? "Tidak ada pendaftaran yang cocok"
                    : "Tidak ada pendaftaran menunggu"
                  : "Tidak ada anggota yang cocok"
              }
              description={
                tab === "pending"
                  ? "Pendaftaran baru akan muncul di sini untuk ditinjau."
                  : "Coba ubah kata kunci pencarian atau filter status."
              }
            />
          ) : tab === "pending" ? (
            <>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border/70 hover:bg-transparent">
                      <TableHead>Calon Anggota</TableHead>
                      <TableHead>Discord</TableHead>
                      <TableHead>Tanggal Daftar</TableHead>
                      <TableHead>Status</TableHead>
                      {current.isOyabun ? (
                        <TableHead className="text-right">Aksi</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.items.map((member) => (
                      <TableRow key={member.id} className="border-border/50">
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <Avatar className="size-8 border border-gold/20">
                              <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                                {getInitials(member.ic_name || member.username)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="text-xs font-medium text-foreground">
                                {member.ic_name}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                @{member.username}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {member.discord_id ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(member.created_at)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={member.status} />
                        </TableCell>
                        {current.isOyabun ? (
                          <TableCell className="text-right">
                            <div className="flex justify-end">
                              <PendingMemberActions
                                member={{
                                  id: member.id,
                                  ic_name: member.ic_name,
                                  username: member.username,
                                }}
                                ranks={ranks}
                              />
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-3 md:hidden">
                {result.items.map((member) => (
                  <div
                    key={member.id}
                    className="rounded-lg border border-border/70 bg-background/25 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="size-9 border border-gold/20">
                          <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                            {getInitials(member.ic_name || member.username)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{member.ic_name}</p>
                          <p className="truncate text-[10px] text-muted-foreground">
                            @{member.username}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={member.status} />
                    </div>
                    <p className="mt-2 text-[10px] text-muted-foreground">
                      Daftar {formatDateTime(member.created_at)}
                      {member.discord_id ? ` · Discord ${member.discord_id}` : ""}
                    </p>
                    {current.isOyabun ? (
                      <div className="mt-3 border-t border-border/60 pt-3">
                        <PendingMemberActions
                          member={{
                            id: member.id,
                            ic_name: member.ic_name,
                            username: member.username,
                          }}
                          ranks={ranks}
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="border-border/70 hover:bg-transparent">
                      <TableHead>Anggota</TableHead>
                      <TableHead>Jabatan</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Bergabung</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.items.map((member) => (
                      <TableRow key={member.id} className="border-border/50">
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <Avatar className="size-8 border border-gold/20">
                              <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                                {getInitials(member.ic_name || member.username)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="text-xs font-medium text-foreground">
                                {member.ic_name}
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                @{member.username}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-gold/90">
                            {member.rank?.name ?? "Tanpa jabatan"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={member.status} />
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(member.approved_at ?? member.created_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end">
                            <MemberActions
                              member={{
                                id: member.id,
                                ic_name: member.ic_name,
                                username: member.username,
                                rank_id: member.rank_id,
                                status: member.status,
                              }}
                              ranks={ranks}
                              isSelf={member.id === current.user.id}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="space-y-3 md:hidden">
                {result.items.map((member) => (
                  <div
                    key={member.id}
                    className="rounded-lg border border-border/70 bg-background/25 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar className="size-9 border border-gold/20">
                          <AvatarFallback className="bg-gold/8 text-[10px] font-semibold text-gold">
                            {getInitials(member.ic_name || member.username)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{member.ic_name}</p>
                          <p className="truncate text-[10px] text-muted-foreground">
                            @{member.username}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={member.status} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                      <span className="text-gold/90">
                        {member.rank?.name ?? "Tanpa jabatan"}
                      </span>
                      <span>{formatDateTime(member.approved_at ?? member.created_at)}</span>
                    </div>
                    <div className="mt-2 flex justify-end border-t border-border/60 pt-2">
                      <MemberActions
                        member={{
                          id: member.id,
                          ic_name: member.ic_name,
                          username: member.username,
                          rank_id: member.rank_id,
                          status: member.status,
                        }}
                        ranks={ranks}
                        isSelf={member.id === current.user.id}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {result.items.length > 0 ? (
            <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[11px] text-muted-foreground">
                Total{" "}
                <span className="tnum font-medium text-foreground">
                  {result.total}
                </span>{" "}
                {tab === "pending" ? "pendaftaran" : "anggota"}
              </p>
              <Pagination
                page={result.page}
                totalPages={result.totalPages}
                makeHref={(target) =>
                  buildUrl({
                    tab,
                    q,
                    status: statusFilter,
                    page: target,
                  })
                }
                label={tab === "pending" ? "pendaftaran" : "anggota"}
              />
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}