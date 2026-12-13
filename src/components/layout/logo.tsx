import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface LogoProps {
  size?: number;
  href?: string | null;
  showText?: boolean;
  name?: string;
  subtitle?: string;
  src?: string;
  className?: string;
  priority?: boolean;
}

export function Logo({
  size = 44,
  href = "/dashboard",
  showText = true,
  name = "Jigokubara",
  subtitle = "Administrasi Organisasi",
  src = "/images/jigokubara-mark.webp",
  className,
  priority = false,
}: LogoProps) {
  const content = (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <span
        className="relative shrink-0 overflow-hidden rounded-[10px] bg-[#0b0614] ring-1 ring-gold/45"
        style={{ width: size, height: size }}
      >
        <Image
          src={src}
          alt={`Logo ${name}`}
          width={size}
          height={size}
          priority={priority}
          unoptimized={!src.startsWith("/images/")}
          className="h-full w-full object-cover"
        />
        <span className="pointer-events-none absolute inset-0 rounded-[10px] ring-1 ring-inset ring-black/40" />
      </span>
      {showText ? (
        <span className="flex min-w-0 flex-col">
          <span
            className="truncate font-heading font-semibold tracking-[0.14em] whitespace-nowrap text-gold uppercase"
            style={{ fontSize: Math.max(13, size * 0.32) }}
          >
            {name}
          </span>
          <span
            className="truncate tracking-[0.1em] whitespace-nowrap text-muted-foreground uppercase"
            style={{ fontSize: Math.max(8, Math.min(9.5, size * 0.2)) }}
          >
            {subtitle}
          </span>
        </span>
      ) : null}
    </span>
  );

  if (!href) return content;

  return (
    <Link href={href} className="inline-flex rounded-md focus-visible:outline-2">
      {content}
    </Link>
  );
}