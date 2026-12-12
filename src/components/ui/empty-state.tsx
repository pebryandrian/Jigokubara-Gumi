import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed border-border/80 bg-card/40 text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className
      )}
    >
      <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.04]" />
      {Icon ? (
        <span className="relative flex size-12 items-center justify-center rounded-full border border-gold/25 bg-gold/5">
          <Icon className="size-5 text-gold/80" aria-hidden="true" />
        </span>
      ) : null}
      <div className="relative space-y-1.5">
        {/* Judul memakai sans, bukan Cinzel: nama menu sudah dekoratif,
            isi keadaan kosong harus cepat terbaca. */}
        <p className="font-sans text-base font-semibold tracking-normal text-foreground normal-case">
          {title}
        </p>
        {description ? (
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="relative pt-1">{action}</div> : null}
    </div>
  );
}