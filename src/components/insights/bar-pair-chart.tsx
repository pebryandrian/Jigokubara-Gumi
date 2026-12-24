import type { CSSProperties } from "react";
import { formatCurrency } from "@/lib/currency";
import { compactAmount } from "@/lib/trend";
import { formatNumber } from "@/lib/utils";
import { Money } from "@/components/ui/money";

export interface BarPairPoint {
  key: string;
  label: string;
  a: number;
  b: number;
}

interface BarPairChartProps {
  points: BarPairPoint[];
  aLabel: string;
  bLabel: string;
  /** Kelas Tailwind warna batang, mis. "bg-emerald-400/80". */
  aClass: string;
  bClass: string;
  /** Kelas warna angka di atas batang. */
  aTextClass?: string;
  bTextClass?: string;
  format: "money" | "count";
  totalA: number;
  totalB: number;
}

/**
 * Grafik batang berpasangan per bulan, dirender di server tanpa pustaka
 * grafik. Setiap bulan punya dua batang (a dan b) dengan angka ringkas di
 * atasnya; legenda bawah menampilkan total periode.
 */
export function BarPairChart({
  points,
  aLabel,
  bLabel,
  aClass,
  bClass,
  aTextClass = "text-foreground/85",
  bTextClass = "text-foreground/85",
  format,
  totalA,
  totalB,
}: BarPairChartProps) {
  const max = Math.max(
    1,
    ...points.flatMap((point) => [point.a, point.b])
  );

  const full = (value: number) =>
    format === "money" ? formatCurrency(value) : `${formatNumber(value)} transaksi`;
  const short = (value: number) =>
    format === "money" ? compactAmount(value) : formatNumber(value);

  return (
    <div className="space-y-3">
      <div
        className="flex items-end gap-1.5 sm:gap-3"
        role="img"
        aria-label={`Grafik ${aLabel} dan ${bLabel} per bulan`}
      >
        {points.map((point, index) => {
          const heightA =
            point.a > 0 ? Math.max(6, Math.round((point.a / max) * 100)) : 0;
          const heightB =
            point.b > 0 ? Math.max(6, Math.round((point.b / max) * 100)) : 0;

          return (
            <div
              key={point.key}
              className="flex min-w-0 flex-1 flex-col items-center"
            >
              {/* Baris angka di atas batang; tinggi tetap agar batang sejajar.
                  Disembunyikan di layar sempit agar tidak bertumpuk. */}
              <div className="flex h-4 w-full items-end justify-center gap-2">
                <span
                  className={`tnum hidden text-center text-[11px] leading-none font-medium whitespace-nowrap sm:block ${aTextClass}`}
                >
                  {point.a > 0 ? short(point.a) : ""}
                </span>
                <span
                  className={`tnum hidden text-center text-[11px] leading-none font-medium whitespace-nowrap sm:block ${bTextClass}`}
                >
                  {point.b > 0 ? short(point.b) : ""}
                </span>
              </div>

              <div className="flex h-28 w-full items-end justify-center gap-1.5">
                <div
                  title={`${aLabel} ${point.label}: ${full(point.a)}`}
                  style={
                    {
                      height: `${heightA}%`,
                      "--bar-delay": `${index * 45}ms`,
                    } as CSSProperties
                  }
                  className={`chart-bar w-full max-w-7 rounded-t-sm transition-opacity hover:opacity-80 ${aClass}`}
                />
                <div
                  title={`${bLabel} ${point.label}: ${full(point.b)}`}
                  style={
                    {
                      height: `${heightB}%`,
                      "--bar-delay": `${index * 45 + 35}ms`,
                    } as CSSProperties
                  }
                  className={`chart-bar w-full max-w-7 rounded-t-sm transition-opacity hover:opacity-80 ${bClass}`}
                />
              </div>

              <span className="mt-1.5 text-xs text-muted-foreground">
                {point.label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-border/60 pt-2.5 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span className={`inline-block size-2.5 rounded-sm ${aClass}`} />
          {aLabel}
          {format === "money" ? (
            <Money value={totalA} className="font-medium text-foreground" />
          ) : (
            <span className="tnum font-medium text-foreground">
              {formatNumber(totalA)}
            </span>
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span className={`inline-block size-2.5 rounded-sm ${bClass}`} />
          {bLabel}
          {format === "money" ? (
            <Money value={totalB} className="font-medium text-foreground" />
          ) : (
            <span className="tnum font-medium text-foreground">
              {formatNumber(totalB)}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
