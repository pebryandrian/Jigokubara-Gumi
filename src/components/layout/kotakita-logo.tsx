import Image from "next/image";
import { cn } from "@/lib/utils";

interface KotakitaLogoProps {
  className?: string;
  priority?: boolean;
}

/**
 * Logo server Kotakita (monogram KK + wordmark). Dipakai di header beranda dan
 * header halaman akses agar identitas server tampil konsisten.
 */
export function KotakitaLogo({ className, priority = false }: KotakitaLogoProps) {
  return (
    <Image
      src="/images/KOTAKITA.1.webp"
      alt="Logo Kotakita"
      width={1021}
      height={736}
      priority={priority}
      sizes="(min-width: 1024px) 96px, 80px"
      className={cn(
        "block h-10 w-auto opacity-90 drop-shadow-[0_0_20px_rgba(212,175,55,0.16)] sm:h-12",
        className
      )}
    />
  );
}
