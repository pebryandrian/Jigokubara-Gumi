import Image from "next/image";
import {
  Bomb,
  Boxes,
  Crosshair,
  FlaskConical,
  Package,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  disnaker: Boxes,
  "barang haram": FlaskConical,
  prepare: Crosshair,
  attachment: Wrench,
  "alat rampok/heist": Bomb,
};

const SIZES = {
  sm: "size-10 rounded-md",
  md: "size-14 rounded-lg",
  lg: "size-16 rounded-lg",
} as const;

const ICON_SIZES = {
  sm: "size-5",
  md: "size-6",
  lg: "size-8",
} as const;

interface ItemThumbProps {
  imagePath: string | null | undefined;
  categoryName?: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}

/**
 * Ikon barang dari public/images/item-inventory.
 * Bila barang belum punya berkas gambar, dipakai ikon kategori
 * agar setiap kartu tetap punya penanda visual.
 * Gambar bersifat dekoratif: nama barang selalu tampil di sebelahnya.
 *
 * `unoptimized` dipakai karena berkasnya sudah webp kecil (1-4 KB),
 * sehingga optimizer Next hanya menambah permintaan tanpa manfaat.
 */
export function ItemThumb({
  imagePath,
  categoryName,
  size = "md",
  className,
}: ItemThumbProps) {
  const Fallback =
    CATEGORY_ICONS[(categoryName ?? "").toLowerCase()] ?? Package;

  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden border border-gold/15 bg-gradient-to-br from-gold/10 via-background/40 to-background/10",
        SIZES[size],
        className
      )}
      aria-hidden="true"
    >
      {imagePath ? (
        <Image
          src={imagePath}
          alt=""
          width={128}
          height={128}
          unoptimized
          className="size-full object-contain p-1"
        />
      ) : (
        <Fallback className={cn("text-gold/55", ICON_SIZES[size])} />
      )}
    </span>
  );
}
