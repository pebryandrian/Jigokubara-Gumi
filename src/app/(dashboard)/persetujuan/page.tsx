import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpFromLine, Handshake, Hammer, HandCoins } from "lucide-react";
import { requireAnyPermission } from "@/lib/permissions";
import { PageHeader } from "@/components/layout/page-header";
import { ExportButton } from "@/components/ui/export-button";
import {
  DepositReviewQueue,
  isDepositSubTab,
} from "@/components/review/deposit-review-queue";
import {
  OrderReviewQueue,
  isOrderSubTab,
} from "@/components/review/order-review-queue";
import {
  CraftingReviewQueue,
  isCraftingSubTab,
} from "@/components/review/crafting-review-queue";
import {
  BusinessReviewQueue,
  isBusinessSubTab,
} from "@/components/review/business-review-queue";
import { getPendingApprovalCounts } from "@/services/approvals";
import type {
  BusinessStatus,
  CraftingStatus,
  DepositStatus,
  OrderStatus,
} from "@/types";

export const metadata: Metadata = { title: "Persetujuan" };

type Tab = "withdraw" | "setoran" | "crafting" | "bisnis";

const TABS: { value: Tab; label: string; icon: typeof HandCoins }[] = [
  { value: "withdraw", label: "Permintaan Withdraw", icon: ArrowUpFromLine },
  { value: "setoran", label: "Verifikasi Setoran", icon: HandCoins },
  { value: "crafting", label: "Laporan Crafting", icon: Hammer },
  { value: "bisnis", label: "Transaksi Bisnis", icon: Handshake },
];

interface PersetujuanPageProps {
  searchParams: Promise<{
    tab?: string;
    sub?: string;
    page?: string;
  }>;
}

function buildUrl(params: { tab: Tab; sub?: string; page?: number }) {
  const search = new URLSearchParams({ tab: params.tab });
  if (params.sub && params.sub !== "menunggu") search.set("sub", params.sub);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  return `/persetujuan?${search.toString()}`;
}

export default async function PersetujuanPage({
  searchParams,
}: PersetujuanPageProps) {
  const current = await requireAnyPermission([
    "orders.review",
    "deposits.review",
  ]);
  const params = await searchParams;

  const canReviewOrders =
    current.isOyabun || current.permissions.includes("orders.review");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");
  const approvalCounts = await getPendingApprovalCounts({
    canReviewOrders,
    canReviewDeposits,
  });

  // Hanya tab yang boleh diakses yang ditampilkan.
  const availableTabs = TABS.filter((tab) =>
    tab.value === "setoran" ? canReviewDeposits : canReviewOrders
  );

  const requestedTab = TABS.some((tab) => tab.value === params.tab)
    ? (params.tab as Tab)
    : null;
  const tab: Tab =
    requestedTab && availableTabs.some((item) => item.value === requestedTab)
      ? requestedTab
      : (availableTabs[0]?.value ?? "withdraw");

  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);

  const sub =
    tab === "withdraw"
      ? isOrderSubTab(params.sub)
        ? (params.sub as OrderStatus | "all" | "hutang")
        : "menunggu"
      : tab === "setoran"
        ? isDepositSubTab(params.sub)
          ? (params.sub as DepositStatus | "all" | "hutang")
          : "menunggu"
        : tab === "bisnis"
          ? isBusinessSubTab(params.sub)
            ? (params.sub as BusinessStatus | "all")
            : "menunggu"
          : isCraftingSubTab(params.sub)
            ? (params.sub as CraftingStatus | "all")
            : "menunggu";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Antrean Persetujuan"
        title="Persetujuan"
        description="Tinjau withdraw, setoran, crafting, dan bisnis."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {TABS.map((item) => {
              const allowed = availableTabs.some(
                (available) => available.value === item.value
              );
              const active = tab === item.value;
              const pending = approvalCounts[item.value];

              if (!allowed) {
                return (
                  <span
                    key={item.value}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2.5 py-1 text-xs text-muted-foreground"
                    title="Tidak ada izin untuk tab ini"
                  >
                    <item.icon className="size-3.5" />
                    {item.label}
                  </span>
                );
              }

              return (
                <Link
                  key={item.value}
                  href={buildUrl({ tab: item.value })}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? "border-gold/40 bg-gold/10 text-gold"
                      : "border-border/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <item.icon className="size-3.5" />
                  {item.label}
                  {pending > 0 ? (
                    <span
                      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular-nums ${
                        active
                          ? "bg-gold/20 text-gold"
                          : "bg-status-pending/20 text-status-pending"
                      }`}
                    >
                      {pending > 99 ? "99+" : pending}
                      <span className="sr-only"> menunggu verifikasi</span>
                    </span>
                  ) : null}
                </Link>
              );
            })}
            {tab === "withdraw" && canReviewOrders ? (
              <ExportButton
                dataset="withdraw"
                params={{ status: sub }}
                label="Ekspor withdraw"
              />
            ) : null}
            {tab === "setoran" && canReviewDeposits ? (
              <ExportButton
                dataset="setoran"
                params={{ status: sub }}
                label="Ekspor setoran"
              />
            ) : null}
          </div>
        }
      />

      {tab === "withdraw" ? (
        <OrderReviewQueue
          currentUserId={current.user.id}
          sub={sub as OrderStatus | "all" | "hutang"}
          page={page}
        />
      ) : tab === "setoran" ? (
        <DepositReviewQueue
          currentUserId={current.user.id}
          sub={sub as DepositStatus | "all" | "hutang"}
          page={page}
        />
      ) : tab === "bisnis" ? (
        <BusinessReviewQueue
          currentUserId={current.user.id}
          sub={sub as BusinessStatus | "all"}
          page={page}
        />
      ) : (
        <CraftingReviewQueue
          currentUserId={current.user.id}
          sub={sub as CraftingStatus | "all"}
          page={page}
        />
      )}
    </div>
  );
}
