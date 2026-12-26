import { cn } from "@/lib/utils";

interface GoldDividerProps {
  className?: string;
  label?: string;
}

export function GoldDivider({ className, label }: GoldDividerProps) {
  if (label) {
    return (
      <div
        className={cn("flex items-center gap-3", className)}
        role="separator"
        aria-label={label}
      >
        <span className="h-px flex-1 bg-gold/20" />
        <span className="font-heading text-[11px] tracking-[0.3em] text-gold/80 uppercase">
          {label}
        </span>
        <span className="h-px flex-1 bg-gold/20" />
      </div>
    );
  }

  return (
    <div
      className={cn("h-px w-full bg-gold/15", className)}
      role="separator"
      aria-hidden="true"
    />
  );
}
