import { cn } from "@/lib/utils";
import {
  CURRENCY_PREFIX,
  formatCurrencyAmount,
} from "@/lib/currency";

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
        title="Harga belum ditentukan"
        className={cn(
          "text-sm font-normal text-muted-foreground",
          mutedClassName
        )}
      >
        —
      </span>
    );
  }

  const negative = value < 0;
  const formatted = formatCurrencyAmount(value);

  return (
    <span
      className={cn("tnum tabular-nums", className)}
      aria-label={`${negative ? "minus " : ""}${formatted} dolar KK in-game`}
    >
      {negative ? "-" : ""}
      {showCurrency ? CURRENCY_PREFIX : ""}
      {formatted}
    </span>
  );
}
