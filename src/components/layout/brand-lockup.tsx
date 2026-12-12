import { Logo } from "@/components/layout/logo";
import { cn } from "@/lib/utils";

interface BrandLockupProps {
  href?: string | null;
  size?: number;
  priority?: boolean;
  className?: string;
  /** Nama elemen yang dibaca `BrandFlight`, mis. `brandmark`. */
  dataFlight?: string;
}

/**
 * Identitas organisasi di header: lambang berbingkai emas dengan nama dan
 * subjudulnya. Dipakai beranda dan panel akses dari satu komponen supaya kedua
 * header persis sama — `BrandFlight` memindahkannya sebagai satu kesatuan.
 */
export function BrandLockup({
  href = null,
  size = 44,
  priority = false,
  className,
  dataFlight,
}: BrandLockupProps) {
  return (
    <div
      data-flight={dataFlight}
      className={cn("flex w-fit shrink-0 items-center gap-3.5", className)}
    >
      <Logo href={href} size={size} priority={priority} showText={false} />
      <div className="flex min-w-0 flex-col">
        <span className="font-heading text-[15px] leading-none font-semibold tracking-[0.2em] text-gold uppercase">
          Jigokubara
        </span>
        <span className="mt-1.5 text-[11px] leading-none tracking-[0.18em] text-muted-foreground uppercase">
          Administrasi Organisasi
        </span>
      </div>
    </div>
  );
}
