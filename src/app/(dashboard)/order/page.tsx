import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Clock3,
  Crosshair,
  History,
  Package,
  PackageOpen,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listCatalog } from "@/services/inventory";
import { listMyDeposits } from "@/services/deposits";
import { listMyOrders } from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { ExportButton } from "@/components/ui/export-button";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import { orderDebtBreakdown } from "@/lib/debt";
import { DepositWithdrawForm } from "@/components/orders/deposit-withdraw-form";
import { CancelOrderButton } from "@/components/orders/cancel-order-button";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/utils";
import {
  DEPOSIT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  type Deposit,
  type Order,
} from "@/types";

export const metadata: Metadata = { title: "Deposit/Withdraw" };

type Tab = "deposit" | "disnaker" | "riwayat";

const TABS: { value: Tab; label: string; icon: typeof History }[] = [
  { value: "deposit", label: "Deposit", icon: ArrowDownToLine },
  {
    value: "disnaker",
    label: "Barang Disnaker & Barham",
    icon: Boxes,
  },
  { value: "riwayat", label: "Riwayat", icon: History },
];

/** Nilai tab lama (`setor`/`ambil`) tetap diterima agar tautan lama hidup. */
const LEGACY_TABS: Record<string, Tab> = {
  setor: "deposit",
};

/**
 * Tab withdraw lama dipindahkan ke menu Withdraw Prepare.
 * Tautan lama tetap diarahkan ke sana.
 */
const MOVED_TO_PO = new Set(["withdraw", "ambil", "prepare"]);

/** Kategori barang pada tab Barang Disnaker & Barham. */
const DISNAKER_CATEGORIES = ["Disnaker", "Barang Haram"];

interface OrderPageProps {
  searchParams: Promise<{ tab?: string }>;
}

interface HistoryEntry {
  key: string;
  kind: "deposit" | "withdraw";
  created_at: string;
  title: string;
  detail: string;
  amount: number | null;
  amountKotor: number;
  status: string;
  statusLabel: string;
  paymentLabel?: string | null;
  note: string | null;
  proofUrl: string | null;
  rejection: string | null;
  orderId?: string;
  cancellable?: boolean;
}

function buildHistory(deposits: Deposit[], orders: Order[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];

  // Deposit dalam satu kiriman disimpan per barang dengan `batch_id` sama.
  // Gabungkan agar catatan dan bukti tidak tampil berulang.
  const batches = new Map<string, Deposit[]>();

  for (const deposit of deposits) {
    const key = `${deposit.batch_id ?? deposit.id}:${deposit.status}`;
    const existing = batches.get(key);
    if (existing) existing.push(deposit);
    else batches.set(key, [deposit]);
  }

  for (const group of batches.values()) {
    const first = group[0];
    const total = group.reduce((sum, row) => sum + row.value, 0);
    const isBatch = group.length > 1;

    entries.push({
      key: `deposit-${first.batch_id ?? first.id}-${first.status}`,
      kind: "deposit",
      created_at: first.created_at,
      title: group
        .map((row) => `${row.quantity} ${STOCK_UNIT_LABEL} ${row.item_name ?? "Barang"}`)
        .join(", "),
      detail: first.batch_id
        ? `Batch #${first.batch_id.slice(0, 6).toUpperCase()}${
            isBatch ? ` · ${group.length} barang` : ""
          }`
        : "",
      amount: total,
      amountKotor: 0,
      status: first.status,
      statusLabel: DEPOSIT_STATUS_LABELS[first.status],
      note: group.find((row) => row.note)?.note ?? null,
      proofUrl: group.find((row) => row.proof_url)?.proof_url ?? null,
      rejection:
        group.find((row) => row.rejection_reason)?.rejection_reason ?? null,
    });
  }

  for (const order of orders) {
    const lines = (order.items ?? [])
      .map(
        (item) =>
          `${item.quantity} ${item.bundle_item_id ? "Paket" : STOCK_UNIT_LABEL} ${item.item_name}`
      )
      .join(", ");
    const isDebt = order.payment_status === "hutang";
    const debt = orderDebtBreakdown(order);
    const partiallyPaid =
      isDebt && ((order.paid_bersih ?? 0) + (order.paid_kotor ?? 0)) > 0;

    entries.push({
      key: `withdraw-${order.id}`,
      kind: "withdraw",
      created_at: order.created_at,
      title: lines || "Permintaan withdraw",
      detail: `#${order.id.slice(0, 8).toUpperCase()}`,
      amount: isDebt ? debt.bersih || null : order.total_bersih || null,
      amountKotor: isDebt ? debt.kotor : order.total_kotor,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status],
      paymentLabel: isDebt
        ? partiallyPaid
          ? "Sisa hutang"
          : "Hutang"
        : null,
      note: order.note,
      proofUrl: order.proof_url ?? null,
      rejection: order.rejection_reason,
      orderId: order.id,
      cancellable: order.status === "menunggu",
    });
  }

  return entries.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export default async function OrderPage({ searchParams }: OrderPageProps) {
  await requireActiveMember();
  const params = await searchParams;

  const requested = params.tab ?? "";

  // Tautan lama ke tab withdraw diarahkan ke menu Withdraw Prepare.
  if (MOVED_TO_PO.has(requested)) redirect("/po");

  const tab: Tab = TABS.some((item) => item.value === requested)
    ? (requested as Tab)
    : (LEGACY_TABS[requested] ?? "deposit");

  const [catalog, deposits, orders] = await Promise.all([
    listCatalog({ sort: "nama", perPage: 200 }),
    listMyDeposits({ limit: 50 }),
    listMyOrders({ limit: 50 }),
  ]);

  const depositItems = catalog.items.filter((item) => !item.is_sellable);
  const disnakerItems = catalog.items.filter(
    (item) =>
      DISNAKER_CATEGORIES.includes(item.category_name ?? "") &&
      // Withdraw hanya untuk barang yang memang bisa dijual; sisanya
      // barang setoran (is_sellable = false).
      item.is_sellable
  );
  const history = buildHistory(deposits.items, orders.items);

  const pendingCount =
    history.filter(
      (entry) => entry.status === "menunggu" && entry.kind === "deposit"
    ).length +
    orders.items.filter((order) => order.status === "menunggu").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brankas Barang"
        title="Deposit/Withdraw"
        description="Kirim deposit atau withdraw barang brankas."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-xs text-status-pending"
              >
                <Clock3 className="size-3.5" />
                {pendingCount} menunggu
              </Badge>
            ) : null}
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
            >
              <Link href="/brankas">
                <Package className="size-4 text-gold" />
                Lihat Brankas
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 border-gold/35 text-xs text-gold hover:border-gold/55"
            >
              <Link href="/po">
                <PackageOpen className="size-4" />
                Withdraw Prepare
              </Link>
            </Button>
            {tab === "riwayat" ? (
              <>
                <ExportButton
                  dataset="setoran"
                  label="Ekspor setoran"
                  className="h-8 text-xs"
                />
                <ExportButton
                  dataset="withdraw"
                  label="Ekspor withdraw"
                  className="h-8 text-xs"
                />
              </>
            ) : (
              <ExportButton
                dataset={tab === "deposit" ? "setoran" : "withdraw"}
                label="Ekspor riwayat"
                className="h-8 text-xs"
              />
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 pb-1">
        {TABS.map((item) => (
          <Link
            key={item.value}
            href={
              item.value === "deposit" ? "/order" : `/order?tab=${item.value}`
            }
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === item.value
                ? "border-gold text-gold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <item.icon className="size-4" />
            {item.label}
            {item.value === "riwayat" && history.length > 0 ? (
              <span className="tnum rounded-full border border-border/70 px-1.5 py-0.5 text-xs text-muted-foreground">
                {history.length}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      {tab === "deposit" ? (
        catalog.error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            {catalog.error}
          </div>
        ) : (
          <DepositWithdrawForm mode="deposit" items={depositItems} />
        )
      ) : null}

      {tab === "disnaker" ? (
        catalog.error ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            {catalog.error}
          </div>
        ) : disnakerItems.length === 0 ? (
          <Card className="surface-panel border-gold/15">
            <CardContent>
              <EmptyState
                icon={Boxes}
                title="Belum ada barang Disnaker atau Barang Haram yang bisa di-withdraw"
                description="Tandai barang bisa dijual dan isi harga jualnya di Kelola Barang. Selama belum, barang tersebut hanya tersedia di tab Deposit."
              />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 rounded-md border border-gold/25 bg-gold/5 px-3 py-2.5">
              <Crosshair className="mt-0.5 size-4 shrink-0 text-gold" />
              <p className="text-xs leading-relaxed text-muted-foreground">
                Barang Disnaker dan Barang Haram diambil langsung dari brankas.
                Barang yang belum punya harga jual berlabel{" "}
                <span className="font-medium text-foreground">Tanpa harga</span>{" "}
                dan belum bisa di-withdraw sampai harganya diatur di Kelola
                Barang.
              </p>
            </div>
            <DepositWithdrawForm mode="withdraw" items={disnakerItems} />
          </div>
        )
      ) : null}

      {tab === "riwayat" ? (
        <Card className="surface-panel border-gold/15">
          <CardContent>
            {deposits.error || orders.error ? (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                {deposits.error ?? orders.error}
              </div>
            ) : history.length === 0 ? (
              <EmptyState
                icon={History}
                title="Belum ada riwayat"
              />
            ) : (
              <ul className="divide-y divide-border/60">
                {history.map((entry) => (
                  <li key={entry.key} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border ${
                            entry.kind === "deposit"
                              ? "border-gold/25 bg-gold/8 text-gold"
                              : "border-status-completed/25 bg-status-completed/8 text-status-completed"
                          }`}
                        >
                          {entry.kind === "deposit" ? (
                            <ArrowDownToLine className="size-4" />
                          ) : (
                            <ArrowUpFromLine className="size-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="line-clamp-2 text-xs leading-snug font-medium text-foreground">
                            {entry.title}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {entry.kind === "deposit" ? "Deposit" : "Withdraw"}
                            {entry.detail ? ` · ${entry.detail}` : ""} ·{" "}
                            {formatDateTime(entry.created_at)}
                          </p>
                          {entry.note ? (
                            <p className="mt-1 text-xs text-muted-foreground">
                              Catatan: {entry.note}
                            </p>
                          ) : null}
                          {entry.rejection ? (
                            <p className="mt-1 rounded-md border border-status-rejected/25 bg-status-rejected/8 px-2.5 py-1.5 text-xs leading-relaxed text-status-rejected">
                              Alasan: {entry.rejection}
                            </p>
                          ) : null}
                          {entry.proofUrl ? (
                            <a
                              href={entry.proofUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1.5 text-xs text-gold hover:underline"
                            >
                              <ItemThumb
                                imagePath={entry.proofUrl}
                                size="sm"
                                className="size-9"
                              />
                              Lihat bukti
                            </a>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="text-right">
                          {entry.amount && entry.amount > 0 ? (
                            <Money
                              value={entry.amount}
                              className="text-sm font-semibold text-gold"
                              mutedClassName="text-xs"
                            />
                          ) : null}
                          {entry.amountKotor > 0 ? (
                            <p className="text-xs text-rose-300">
                              <Money
                                value={entry.amountKotor}
                                className="text-xs font-medium"
                              />{" "}
                              Uang Merah
                            </p>
                          ) : null}
                        </div>
                        <StatusBadge
                          status={entry.status}
                          label={entry.statusLabel}
                        />
                        {entry.paymentLabel ? (
                          <span className="rounded-full border border-status-pending/35 bg-status-pending/10 px-2 py-0.5 text-xs font-medium text-status-pending">
                            {entry.paymentLabel}
                          </span>
                        ) : null}
                        {entry.cancellable && entry.orderId ? (
                          <CancelOrderButton orderId={entry.orderId} />
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
