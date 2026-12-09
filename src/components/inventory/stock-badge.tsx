import { cn } from "@/lib/utils";
import { STOCK_STATUS_LABELS, type StockStatus } from "@/types";

const STYLES: Record<StockStatus, string> = {
  tersedia: "border-status-approved/35 bg-status-approved/12 text-status-approved",
  menipis: "border-status-pending/35 bg-status-pending/12 text-status-pending",
  habis: "border-status-rejected/35 bg-status-rejected/12 text-status-rejected",
};

const DOTS: Record<StockStatus, string> = {
  tersedia: "bg-status-approved",
  menipis: "bg-status-pending",
  habis: "bg-status-rejected",
};

export function StockBadge({
  status,
  className,
}: {
  status: StockStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap",
        STYLES[status],
        className
      )}
    >
      <span className={cn("size-1.5 rounded-full", DOTS[status])} />
      {STOCK_STATUS_LABELS[status]}
    </span>
  );
}
