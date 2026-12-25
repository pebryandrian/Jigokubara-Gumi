import { cn } from "@/lib/utils";

export type StatusTone =
  | "pending"
  | "success"
  | "danger"
  | "info"
  | "neutral"
  | "warning";

const STATUS_MAP: Record<
  string,
  { label: string; tone: StatusTone }
> = {
  pending: { label: "Menunggu", tone: "pending" },
  menunggu: { label: "Menunggu", tone: "pending" },
  active: { label: "Aktif", tone: "success" },
  approved: { label: "Disetujui", tone: "success" },
  disetujui: { label: "Disetujui", tone: "success" },
  verified: { label: "Diverifikasi", tone: "success" },
  diverifikasi: { label: "Diverifikasi", tone: "success" },
  rejected: { label: "Ditolak", tone: "danger" },
  ditolak: { label: "Ditolak", tone: "danger" },
  suspended: { label: "Ditangguhkan", tone: "warning" },
  ditangguhkan: { label: "Ditangguhkan", tone: "warning" },
  completed: { label: "Selesai", tone: "info" },
  selesai: { label: "Selesai", tone: "info" },
  cancelled: { label: "Dibatalkan", tone: "neutral" },
  dibatalkan: { label: "Dibatalkan", tone: "neutral" },
  late: { label: "Terlambat", tone: "warning" },
  draft: { label: "Draf", tone: "neutral" },
  inactive: { label: "Nonaktif", tone: "neutral" },
};

const TONE_STYLES: Record<StatusTone, string> = {
  pending: "border-status-pending/35 bg-status-pending/12 text-status-pending",
  success: "border-status-approved/35 bg-status-approved/12 text-status-approved",
  danger: "border-status-rejected/35 bg-status-rejected/12 text-status-rejected",
  info: "border-status-completed/35 bg-status-completed/12 text-status-completed",
  warning: "border-orange-400/35 bg-orange-400/12 text-orange-300",
  neutral: "border-border bg-muted/60 text-muted-foreground",
};

const DOT_STYLES: Record<StatusTone, string> = {
  pending: "bg-status-pending",
  success: "bg-status-approved",
  danger: "bg-status-rejected",
  info: "bg-status-completed",
  warning: "bg-orange-400",
  neutral: "bg-muted-foreground",
};

interface StatusBadgeProps {
  status: string;
  label?: string;
  className?: string;
  withDot?: boolean;
}

export function StatusBadge({
  status,
  label,
  className,
  withDot = true,
}: StatusBadgeProps) {
  const normalized = status.toLowerCase();
  const meta = STATUS_MAP[normalized] ?? {
    label: status,
    tone: "neutral" as StatusTone,
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
        TONE_STYLES[meta.tone],
        className
      )}
    >
      {withDot ? (
        <span
          className={cn(
            "size-1.5 rounded-full shadow-[0_0_6px_currentColor]",
            DOT_STYLES[meta.tone],
            meta.tone === "pending" && "soft-pulse"
          )}
        />
      ) : null}
      {label ?? meta.label}
    </span>
  );
}