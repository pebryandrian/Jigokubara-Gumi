import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  Check,
  Database,
  HandCoins,
  ImageOff,
  Info,
  Minus,
  PackageX,
  Plus,
  ShieldCheck,
  Tag,
} from "lucide-react";
import { requireOyabun } from "@/lib/permissions";
import { getCatalogHealth, listCatalog } from "@/services/inventory";
import { listDepositRules } from "@/services/deposits";
import { getReferenceData } from "@/services/reference";
import { PageHeader } from "@/components/layout/page-header";
import { DepositRuleDialog } from "@/components/deposits/deposit-rule-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatNumber } from "@/lib/utils";
import {
  DEPOSIT_PERIOD_LABELS,
  ITEM_UNIT_LABELS,
  type ItemUnit,
} from "@/types";

export const metadata: Metadata = { title: "Master Data" };

type Tab = "ringkasan" | "setoran" | "referensi";

const TABS: { value: Tab; label: string; icon: typeof Database }[] = [
  { value: "ringkasan", label: "Ringkasan", icon: Database },
  { value: "setoran", label: "Aturan Setoran", icon: HandCoins },
  { value: "referensi", label: "Referensi", icon: ShieldCheck },
];

interface MasterPageProps {
  searchParams: Promise<{ tab?: string }>;
}

function buildUrl(tab: Tab) {
  return tab === "ringkasan" ? "/master" : `/master?tab=${tab}`;
}

export default async function MasterPage({ searchParams }: MasterPageProps) {
  await requireOyabun();
  const params = await searchParams;
  const tab: Tab = TABS.some((item) => item.value === params.tab)
    ? (params.tab as Tab)
    : "ringkasan";

  const [health, catalog, rules, reference] = await Promise.all([
    getCatalogHealth(),
    listCatalog({ includeInactive: true, sort: "nama", perPage: 300 }),
    listDepositRules({ includeInactive: true }),
    getReferenceData(),
  ]);

  const ruleItemIds = new Set(rules.items.map((rule) => rule.item_id));

  const ruleItemOptions = catalog.items
    .filter((item) => !item.is_sellable)
    .map((item) => ({
      id: item.id,
      name: item.name,
      unit: item.unit as ItemUnit,
      deposit_price: item.deposit_price,
    }));

  const availableForRule = ruleItemOptions.filter(
    (item) => !ruleItemIds.has(item.id)
  );

  const activeRules = rules.items.filter((rule) => rule.is_active).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administrasi"
        title="Master Data"
        description="Pusat data acuan: kesehatan katalog, aturan setoran wajib, dan matriks jabatan × izin."
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] text-gold"
          >
            <ShieldCheck className="size-3" />
            Khusus Oyabun
          </Badge>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-1">
        {TABS.map((item) => (
          <Link
            key={item.value}
            href={buildUrl(item.value)}
            className={`-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
              tab === item.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="size-3.5" />
            {item.label}
          </Link>
        ))}
      </div>

      {tab === "ringkasan" ? (
        <div className="space-y-4">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                label: "Barang aktif",
                value: formatNumber(health.totalItems),
                note: `${formatNumber(health.inactiveItems)} nonaktif`,
                icon: Boxes,
                tone: "text-gold",
              },
              {
                label: "Aturan setoran",
                value: formatNumber(activeRules),
                note: `${formatNumber(rules.items.length)} total tercatat`,
                icon: HandCoins,
                tone: "text-status-approved",
              },
              {
                label: "Harga belum lengkap",
                value: formatNumber(
                  health.missingSellPrice + health.missingDepositPrice
                ),
                note: "Barang tanpa harga jual putih atau harga setor",
                icon: Tag,
                tone:
                  health.missingSellPrice + health.missingDepositPrice > 0
                    ? "text-status-pending"
                    : "text-status-approved",
              },
              {
                label: "Tanpa gambar",
                value: formatNumber(health.missingImage),
                note: "Memakai ikon kategori",
                icon: ImageOff,
                tone:
                  health.missingImage > 0
                    ? "text-status-pending"
                    : "text-status-approved",
              },
            ].map((stat) => (
              <Card key={stat.label} className="surface-panel border-gold/12">
                <CardContent className="space-y-1 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                      {stat.label}
                    </p>
                    <stat.icon className={`size-3.5 ${stat.tone}`} />
                  </div>
                  <p className="tnum text-2xl leading-tight font-semibold text-foreground">
                    {stat.value}
                  </p>
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    {stat.note}
                  </p>
                </CardContent>
              </Card>
            ))}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="surface-panel border-gold/15">
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                    <AlertTriangle className="size-4 text-status-pending" />
                  </span>
                  <div>
                    <CardTitle className="text-sm">Perlu dilengkapi</CardTitle>
                    <p className="text-[10px] text-muted-foreground">
                      Barang tanpa harga akan menolak transaksi
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  {
                    label: "Harga jual Uang Putih kosong",
                    value: health.missingSellPrice,
                    note: "Withdraw Uang Putih akan ditolak",
                  },
                  {
                    label: "Harga jual Uang Merah kosong",
                    value: health.missingSellPriceKotor,
                    note: "Withdraw Uang Merah akan ditolak",
                  },
                  {
                    label: "Harga setor kosong",
                    value: health.missingDepositPrice,
                    note: "Deposit barang ini akan ditolak",
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-start justify-between gap-3 rounded-md border border-border bg-background/40 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-foreground">
                        {row.label}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {row.note}
                      </p>
                    </div>
                    <span
                      className={`tnum shrink-0 text-sm font-semibold ${
                        row.value > 0 ? "text-status-pending" : "text-status-approved"
                      }`}
                    >
                      {formatNumber(row.value)}
                    </span>
                  </div>
                ))}

                {health.missingPriceExamples.length > 0 ? (
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    Contoh: {health.missingPriceExamples.join(", ")}.
                  </p>
                ) : null}

                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-8 w-full justify-between border-gold/25 text-[11px] hover:border-gold/45"
                >
                  <Link href="/kelola">
                    <span className="flex items-center gap-1.5">
                      <Tag className="size-3.5 text-gold" />
                      Lengkapi harga di Kelola Barang
                    </span>
                    <ArrowUpRight className="size-3" />
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="surface-panel border-gold/15">
              <CardHeader>
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                    <PackageX className="size-4 text-gold" />
                  </span>
                  <div>
                    <CardTitle className="text-sm">Alur data acuan</CardTitle>
                    <p className="text-[10px] text-muted-foreground">
                      Tempat mengubah tiap jenis data
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  {
                    href: "/kelola",
                    label: "Katalog, kategori, harga",
                    note: "Tambah barang, atur harga putih/merah/setor, restock",
                  },
                  {
                    href: "/master?tab=setoran",
                    label: "Aturan setoran wajib",
                    note: "Target jumlah, periode harian/mingguan, aktif/nonaktif",
                  },
                  {
                    href: "/deposits",
                    label: "Progres setoran anggota",
                    note: "Melihat capaian periode berjalan",
                  },
                  {
                    href: "/settings",
                    label: "Identitas organisasi",
                    note: "Nama, tagline, logo, kontak Discord",
                  },
                ].map((row) => (
                  <Link
                    key={row.href}
                    href={row.href}
                    className="block rounded-md border border-border bg-background/40 px-3 py-2 transition-colors hover:border-gold/35"
                  >
                    <p className="flex items-center justify-between gap-2 text-[11px] font-medium text-foreground">
                      {row.label}
                      <ArrowUpRight className="size-3 shrink-0 text-gold" />
                    </p>
                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                      {row.note}
                    </p>
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "setoran" ? (
        <Card className="surface-panel border-gold/15">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="text-sm">Aturan setoran wajib</CardTitle>
              <p className="text-[10px] text-muted-foreground">
                Satu aturan per barang. Target dan periode dipakai untuk
                menghitung progres anggota.
              </p>
            </div>
            <DepositRuleDialog
              items={availableForRule}
              trigger={
                <Button
                  size="sm"
                  disabled={availableForRule.length === 0}
                  className="h-8 shrink-0 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
                >
                  <Plus className="size-3.5" />
                  Aturan baru
                </Button>
              }
            />
          </CardHeader>
          <CardContent>
            {rules.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {rules.error}
              </div>
            ) : rules.items.length === 0 ? (
              <EmptyState
                icon={HandCoins}
                compact
                title="Belum ada aturan setoran"
                description="Tambahkan barang wajib setor beserta target dan periodenya."
              />
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-lg border border-border sm:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Barang</TableHead>
                        <TableHead className="text-right">Target</TableHead>
                        <TableHead>Periode</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rules.items.map((rule) => (
                        <TableRow key={rule.id}>
                          <TableCell className="text-xs font-medium text-foreground">
                            {rule.item_name ?? "Barang tidak ditemukan"}
                          </TableCell>
                          <TableCell className="tnum text-right text-xs text-foreground">
                            {formatNumber(rule.target_quantity)}{" "}
                            <span className="text-[10px] text-muted-foreground">
                              {rule.item_name ? "satuan" : ""}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {DEPOSIT_PERIOD_LABELS[rule.period]}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={
                                rule.is_active
                                  ? "border-status-approved/30 bg-status-approved/10 text-[9px] text-status-approved"
                                  : "border-border text-[9px] text-muted-foreground"
                              }
                            >
                              {rule.is_active ? "Aktif" : "Nonaktif"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <DepositRuleDialog
                              items={ruleItemOptions}
                              rule={rule}
                              trigger={
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 text-[11px] text-gold hover:text-gold"
                                >
                                  Atur
                                </Button>
                              }
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {/* Ponsel: kartu, bukan tabel yang melebar */}
                <ul className="divide-y divide-border sm:hidden">
                  {rules.items.map((rule) => (
                    <li key={rule.id} className="space-y-1.5 py-3 first:pt-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 text-xs font-medium text-foreground">
                          {rule.item_name ?? "Barang tidak ditemukan"}
                        </p>
                        <Badge
                          variant="outline"
                          className={
                            rule.is_active
                              ? "border-status-approved/30 bg-status-approved/10 text-[9px] text-status-approved"
                              : "border-border text-[9px] text-muted-foreground"
                          }
                        >
                          {rule.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        Target{" "}
                        <span className="tnum text-foreground">
                          {formatNumber(rule.target_quantity)}
                        </span>{" "}
                        · {DEPOSIT_PERIOD_LABELS[rule.period]}
                      </p>
                      <DepositRuleDialog
                        items={ruleItemOptions}
                        rule={rule}
                        trigger={
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 w-full border-gold/25 text-[10px] text-gold"
                          >
                            Atur aturan
                          </Button>
                        }
                      />
                    </li>
                  ))}
                </ul>

                <p className="pt-3 text-[10px] text-muted-foreground">
                  {availableForRule.length === 0
                    ? "Semua barang setoran sudah punya aturan."
                    : `${availableForRule.length} barang setoran belum punya aturan.`}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "referensi" ? (
        <div className="space-y-4">
          {reference.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {reference.error}
            </div>
          ) : null}

          <div className="flex items-start gap-3 rounded-lg border border-gold/30 bg-[#1a1029] px-4 py-3">
            <Info className="mt-0.5 size-4 shrink-0 text-gold" />
            <p className="text-xs leading-relaxed text-foreground/85">
              Matriks ini hanya untuk rujukan. Oyabun selalu memiliki seluruh
              izin; Waka mendapat izin operasional; Aniki hanya membaca. Ubah
              jabatan anggota di{" "}
              <Link href="/organization" className="text-gold hover:underline">
                Organisasi
              </Link>
              .
            </p>
          </div>

          <Card className="surface-panel border-gold/15">
            <CardHeader>
              <CardTitle className="text-sm">
                Jabatan × izin ({reference.ranks.length} jabatan,{" "}
                {reference.permissions.length} izin)
              </CardTitle>
              <p className="text-[10px] text-muted-foreground">
                Centang berarti jabatan memiliki izin tersebut
              </p>
            </CardHeader>
            <CardContent className="px-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Izin</TableHead>
                      {reference.ranks.map((rank) => (
                        <TableHead
                          key={rank}
                          className="text-center whitespace-nowrap"
                        >
                          {rank}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reference.permissions.map((permission) => (
                      <TableRow key={permission.code}>
                        <TableCell className="pl-4">
                          <p className="font-mono text-[11px] text-foreground">
                            {permission.code}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {permission.description ?? "—"}
                          </p>
                        </TableCell>
                        {reference.matrix.map((row) => {
                          const isOyabun = row.rank === "Oyabun";
                          const has =
                            isOyabun || row.codes.has(permission.code);

                          return (
                            <TableCell
                              key={`${permission.code}-${row.rank}`}
                              className="text-center"
                            >
                              {has ? (
                                <span
                                  className={`inline-flex size-5 items-center justify-center rounded-full ${
                                    isOyabun
                                      ? "bg-gold/15 text-gold"
                                      : "bg-status-approved/15 text-status-approved"
                                  }`}
                                  title={
                                    isOyabun
                                      ? "Oyabun selalu memiliki seluruh izin"
                                      : "Dimiliki jabatan ini"
                                  }
                                >
                                  <Check className="size-3" strokeWidth={3} />
                                </span>
                              ) : (
                                <Minus className="mx-auto size-3 text-muted-foreground/40" />
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="surface-panel border-gold/15">
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
                  <BadgeCheck className="size-4 text-gold" />
                </span>
                <div>
                  <CardTitle className="text-sm">Kategori brankas</CardTitle>
                  <p className="text-[10px] text-muted-foreground">
                    {catalog.total} barang tercatat di katalog
                  </p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {[
                "Disnaker",
                "Barang Haram",
                "Prepare",
                "Attachment",
                "Alat Rampok/Heist",
              ].map((name) => {
                const count = catalog.items.filter(
                  (item) => item.category_name === name
                ).length;

                return (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/40 px-2.5 py-1 text-[10px] text-foreground"
                  >
                    {name}
                    <span className="tnum text-muted-foreground">
                      {formatNumber(count)}
                    </span>
                  </span>
                );
              })}
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-2.5 py-1 text-[10px] text-muted-foreground">
                {ITEM_UNIT_LABELS.paket} / {ITEM_UNIT_LABELS.pcs} /{" "}
                {ITEM_UNIT_LABELS.clip}
              </span>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
