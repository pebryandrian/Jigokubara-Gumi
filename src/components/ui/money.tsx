import { cn } from "@/lib/utils";

interface MoneyProps {
  value: number | null | undefined;
  className?: string;
  mutedClassName?: string;
  showCurrency?: boolean;
}

export function Money({
  value,
  className,
  mutedClassName,
  showCurrency = true,
}: MoneyProps) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return (
      <span
        className={cn(
          "text-sm font-normal text-muted-foreground italic",
          mutedClassName
        )}
      >
        Belum ditentukan
      </span>
    );
  }

  const negative = value < 0;
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(Math.abs(value));

  return (
    <span
      className={cn("tnum tabular-nums", className)}
      aria-label={`${negative ? "minus " : ""}${formatted} dolar in-game`}
    >
      {negative ? "-" : ""}
      {showCurrency ? "$" : ""}
      {formatted}
    </span>
  );
}