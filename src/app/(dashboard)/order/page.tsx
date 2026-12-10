import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Clock3,
  HandCoins,
  History,
  Package,
  ShoppingBag,
} from "lucide-react";
import { requireActiveMember } from "@/lib/permissions";
import { listCatalog } from "@/services/inventory";
import { listMyDeposits } from "@/services/deposits";
import { listMyOrders } from "@/services/orders";
import { PageHeader } from "@/components/layout/page-header";
import { DepositDialog } from "@/components/deposits/deposit-dialog";
import { OrderDialog } from "@/components/orders/order-dialog";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { CancelOrderButton } from "@/components/orders/cancel-order-button";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime } from "@/lib/utils";
import {
  CURRENCY_LABELS,
  DEPOSIT_STATUS_LABELS,
  ITEM_UNIT_LABELS,
  ORDER_STATUS_LABELS,
  type Deposit,
  type ItemStock,
  type Order,
} from "@/types";

export const metadata: Metadata = { title: "Deposit/Withdraw" };

type Tab = "deposit" | "withdraw" | "riwayat";

const TABS: { value: Tab; label: string; icon: typeof HandCoins }[] = [
  { value: "deposit", label: "Deposit", icon: ArrowDownToLine },
  { value: "withdraw", label: "Withdraw", icon: ArrowUpFromLine },
  { value: "riwayat", label: "Riwayat", icon: History },
];

/** Nilai tab lama (`setor`/`ambil`) tetap diterima agar tautan lama hidup. */
const LEGACY_TABS: Record<string, Tab> = {
  setor: "deposit",
  ambil: "withdraw",
};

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
  note: string | null;
  rejection: string | null;
  orderId?: string;
  cancellable?: boolean;
}

function StockLabel({ item }: { item: ItemStock }) {
  return (
    <span className="tnum text-xl leading-tight font-semibold text-foreground">
      {item.available_pcs}{" "}
      <span className="text-[11px] font-normal text-muted-foreground">Pcs</span>
    </span>
  );
}

function ItemMeta({ item }: { item: ItemStock }) {
  return (
    <p className="mt-0.5 truncate text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
      {item.category_name ?? "Tanpa kategori"}
      {item.subcategory ? ` · ${item.subcategory}` : ""}
      {item.pack_size > 1 ? ` · 1 paket = ${item.pack_size} pcs` : ""}
    </p>
  );
}

function CardHeaderRow({ item }: { item: ItemStock }) {
  return (
    <div className="flex items-start gap-2.5 border-b border-border/60 px-4 pt-3.5 pb-3">
      <ItemThumb
        imagePath={item.image_path}
        categoryName={item.category_name}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
        <ItemMeta item={item} />
      </div>
    </div>
  );
}

function DepositCard({ item }: { item: ItemStock }) {
  const disabled = item.deposit_price === null;

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border/70 bg-background/30 transition-colors hover:border-gold/35">
      <CardHeaderRow item={item} />
      <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
              Stok brankas
            </p>
            <StockLabel item={item} />
          </div>
          <div className="text-right">
            <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
              Harga deposit
            </p>
            <p className="mt-0.5 flex items-center justify-end gap-1.5">
              <Money
                value={item.deposit_price}
                className="text-sm font-semibold text-gold"
                mutedClassName="text-[11px]"
              />
              <span className="text-[9px] tracking-wide text-muted-foreground uppercase">
                / {ITEM_UNIT_LABELS[item.unit]}
              </span>
            </p>
          </div>
        </div>

        {disabled ? (
          <p className="rounded-md border border-status-pending/25 bg-status-pending/8 px-2.5 py-1.5 text-[10px] leading-relaxed text-status-pending">
            Harga deposit belum diatur. Hubungi pengelola.
          </p>
        ) : null}

        <div className="mt-auto border-t border-border/50 pt-3">
          <DepositDialog
            item={{
              id: item.id,
              name: item.name,
              unit: item.unit,
              deposit_price: item.deposit_price,
            }}
            trigger={
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                className="h-8 w-full gap-1.5 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
              >
                <ArrowDownToLine className="size-3.5" />
                Deposit
              </Button>
            }
          />
        </div>
      </div>
    </article>
  );
}

function WithdrawCard({ item }: { item: ItemStock }) {
  const empty = item.available_stock <= 0;

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border/70 bg-background/30 transition-colors hover:border-gold/35">
      <CardHeaderRow item={item} />
      <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-[10px] tracking-[0.18em] text-muted-foreground uppercase">
              Stok brankas
            </p>
            <StockLabel item={item} />
          </div>
          <div className="text-right">
            <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
              Harga jual
            </p>
            <p className="mt-0.5 flex items-center justify-end gap-1.5">
              <Money
                value={item.sell_price}
                className="text-sm font-semibold text-gold"
                mutedClassName="text-[11px]"
              />
              {item.sell_price !== null ? (
                <span className="rounded border border-border/70 px-1.5 py-0.5 text-[9px] tracking-wide text-muted-foreground uppercase">
                  {CURRENCY_LABELS[item.currency]}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="mt-auto border-t border-border/50 pt-3">
          <OrderDialog
            item={{
              id: item.id,
              name: item.name,
              unit: item.unit,
              available_stock: item.available_stock,
              sell_price: item.sell_price,
              currency: item.currency,
            }}
            trigger={
              <Button
                type="button"
                size="sm"
                disabled={empty}
                className="h-8 w-full gap-1.5 bg-gold text-[11px] text-[#0B0614] hover:bg-[#c5a133] disabled:bg-muted disabled:text-muted-foreground"
              >
                <ArrowUpFromLine className="size-3.5" />
                {empty ? "Stok habis" : "Withdraw"}
              </Button>
            }
          />
        </div>
      </div>
    </article>
  );
}

function buildHistory(deposits: Deposit[], orders: Order[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];

  for (const deposit of deposits) {
    entries.push({
      key: `deposit-${deposit.id}`,
      kind: "deposit",
      created_at: deposit.created_at,
      title: `${deposit.quantity}× ${deposit.item_name ?? "Barang"}`,
      detail: deposit.unit ? ITEM_UNIT_LABELS[deposit.unit] : "",
      amount: deposit.value,
      amountKotor: 0,
      status: deposit.status,
      statusLabel: DEPOSIT_STATUS_LABELS[deposit.status],
      note: deposit.note,
      rejection: deposit.rejection_reason,
    });
  }

  for (const order of orders) {
    const lines = (order.items ?? [])
      .map((item) => `${item.quantity}× ${item.item_name}`)
      .join(", ");

    entries.push({
      key: `withdraw-${order.id}`,
      kind: "withdraw",
      created_at: order.created_at,
      title: lines || "Permintaan withdraw",
      detail: `#${order.id.slice(0, 8).toUpperCase()}`,
      amount: order.total_bersih || null,
      amountKotor: order.total_kotor,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status],
      note: order.note,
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
  const tab: Tab = TABS.some((item) => item.value === requested)
    ? (requested as Tab)
    : (LEGACY_TABS[requested] ?? "deposit");

  const [catalog, deposits, orders] = await Promise.all([
    listCatalog({ sort: "nama", perPage: 200 }),
    listMyDeposits({ limit: 50 }),
    listMyOrders({ limit: 50 }),
  ]);

  const depositItems = catalog.items.filter((item) => !item.is_sellable);
  const withdrawItems = catalog.items.filter((item) => item.is_sellable);
  const history = buildHistory(deposits.items, orders.items);

  const pendingCount =
    deposits.items.filter((deposit) => deposit.status === "menunggu").length +
    orders.items.filter((order) => order.status === "menunggu").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Brankas Barang"
        title="Deposit/Withdraw"
        description="Deposit barang Disnaker dan Barang Haram ke brankas, atau withdraw Prepare, Attachment, dan Alat Rampok/Heist."
        actions={
          <div className="flex items-center gap-2">
            {pendingCount > 0 ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-status-pending/30 bg-status-pending/10 px-2.5 py-1 text-[10px] text-status-pending"
              >
                <Clock3 className="size-3" />
                {pendingCount} menunggu
              </Badge>
            ) : null}
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-[11px]"
            >
              <Link href="/brankas">
                <Package className="size-3.5 text-gold" />
                Lihat Brankas
              </Link>
            </Button>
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
            <item.icon className="size-3.5" />
            {item.label}
            {item.value === "riwayat" && history.length > 0 ? (
              <span className="tnum rounded-full border border-border/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                {history.length}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      {tab === "deposit" ? (
        <>
          <div className="flex items-start gap-3 rounded-lg border border-gold/20 bg-gold/5 px-4 py-3">
            <ArrowDownToLine className="mt-0.5 size-4 shrink-0 text-gold" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Barang Disnaker dan Barang Haram tidak dijual di kantor. Deposit ke
              brankas; stok dan pendapatanmu bertambah setelah Waka
              memverifikasi.
            </p>
          </div>

          {catalog.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {catalog.error}
            </div>
          ) : depositItems.length === 0 ? (
            <Card className="surface-panel border-gold/15">
              <CardContent>
                <EmptyState
                  icon={HandCoins}
                  title="Belum ada barang deposit"
                  description="Pengelola perlu menandai barang Disnaker atau Barang Haram di Kelola Barang."
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {depositItems.map((item) => (
                <DepositCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </>
      ) : null}

      {tab === "withdraw" ? (
        <>
          <div className="flex items-start gap-3 rounded-lg border border-gold/20 bg-gold/5 px-4 py-3">
            <ArrowUpFromLine className="mt-0.5 size-4 shrink-0 text-gold" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Prepare, Attachment, dan Alat Rampok/Heist dijual di kantor. Stok
              dicadangkan saat permintaan dikirim, lalu Waka menyetujui
              withdraw.
            </p>
          </div>

          {catalog.error ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {catalog.error}
            </div>
          ) : withdrawItems.length === 0 ? (
            <Card className="surface-panel border-gold/15">
              <CardContent>
                <EmptyState
                  icon={ShoppingBag}
                  title="Belum ada barang yang dijual"
                  description="Barang Prepare, Attachment, atau Alat Rampok/Heist akan muncul di sini."
                />
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {withdrawItems.map((item) => (
                <WithdrawCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </>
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
                description="Deposit dan withdraw yang kamu kirim akan muncul di sini."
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
                          <p className="truncate text-xs font-medium text-foreground">
                            {entry.title}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            {entry.kind === "deposit" ? "Deposit" : "Withdraw"}
                            {entry.detail ? ` · ${entry.detail}` : ""} ·{" "}
                            {formatDateTime(entry.created_at)}
                          </p>
                          {entry.note ? (
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              Catatan: {entry.note}
                            </p>
                          ) : null}
                          {entry.rejection ? (
                            <p className="mt-1 rounded-md border border-status-rejected/25 bg-status-rejected/8 px-2.5 py-1.5 text-[11px] leading-relaxed text-status-rejected">
                              Alasan: {entry.rejection}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="text-right">
                          {entry.amount && entry.amount > 0 ? (
                            <Money
                              value={entry.amount}
                              className="text-sm font-semibold text-gold"
                              mutedClassName="text-[10px]"
                            />
                          ) : null}
                          {entry.amountKotor > 0 ? (
                            <p className="text-[10px] text-rose-300">
                              <Money
                                value={entry.amountKotor}
                                className="text-[10px] font-medium"
                              />{" "}
                              Uang Merah
                            </p>
                          ) : null}
                        </div>
                        <StatusBadge
                          status={entry.status}
                          label={entry.statusLabel}
                        />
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
