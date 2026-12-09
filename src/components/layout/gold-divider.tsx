import { cn } from "@/lib/utils";

interface GoldDividerProps {
  className?: string;
  label?: string;
  compact?: boolean;
}

export function GoldDivider({ className, label, compact }: GoldDividerProps) {
  if (label) {
    return (
      <div
        className={cn("flex items-center gap-3", className)}
        role="separator"
        aria-label={label}
      >
        <span className="h-px flex-1 bg-gradient-to-r from-transparent via-gold/40 to-gold/60" />
        <span className="font-heading text-[10px] tracking-[0.3em] text-gold/80 uppercase">
          {label}
        </span>
        <span className="h-px flex-1 bg-gradient-to-l from-transparent via-gold/40 to-gold/60" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center gap-2",
        compact ? "py-1" : "py-2",
        className
      )}
      role="separator"
      aria-hidden="true"
    >
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-gold/30 to-gold/50" />
      <span className="size-1.5 rotate-45 border border-gold/70 bg-gold/20" />
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-gold/30 to-gold/50" />
    </div>
  );
}