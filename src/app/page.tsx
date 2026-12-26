import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BrandLockup } from "@/components/layout/brand-lockup";
import { KotakitaLogo } from "@/components/layout/kotakita-logo";

export const metadata: Metadata = {
  title: { absolute: "Jigokubara-Gumi" },
  description:
    "Buku catatan resmi organisasi Jigokubara-Gumi untuk server FiveM Kotakita: brankas uang, stok barang, order, setoran, dan pendapatan anggota.",
};

export default function HomePage() {
  return (
    <div className="relative isolate flex min-h-svh flex-col overflow-x-clip">
      <header className="relative mx-auto w-full max-w-7xl px-5 sm:px-8 2xl:max-w-[88rem]">
        <div className="flex items-center justify-between gap-4 border-b border-border/60 py-5 lg:py-6">
          {/* Identitas organisasi: titik awal penerbangan ke panel halaman
              akses. Bentuknya sama persis di kedua halaman. */}
          <BrandLockup dataFlight="brandmark" priority />
          <div className="flex items-center gap-3 sm:gap-5">
            <span
              aria-hidden
              className="hidden h-9 w-px bg-border/70 sm:block"
            />
            {/* Logo server: titik awal penerbangan ke kanan atas kolom form. */}
            <span data-flight="kotakita" className="flex items-center">
              <KotakitaLogo priority className="lg:h-11" />
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 content-center items-center gap-5 px-5 pt-4 pb-8 sm:gap-10 sm:px-8 sm:pt-6 sm:pb-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-12 lg:py-5 xl:gap-16 xl:py-8 2xl:max-w-[88rem]">
        <div className="relative order-1 flex items-center justify-center lg:order-2 lg:pb-0">
          {/* Lambang besar: titik awal penerbangan ke panel halaman akses. */}
          <div
            data-flight="emblem"
            className="w-[min(44vw,200px)] sm:w-[min(50vw,300px)] md:w-[min(28vw,300px)] lg:w-[min(30vw,320px)] xl:w-full xl:max-w-[420px] 2xl:max-w-[500px]"
          >
            <Image
              src="/images/jigokubara-logo.webp"
              alt="Lambang Jigokubara-Gumi"
              width={1024}
              height={1181}
              priority
              unoptimized
              sizes="(min-width: 1280px) 420px, (min-width: 768px) 300px, 50vw"
              className="h-auto w-full object-contain"
            />
          </div>
        </div>

        <div className="relative order-2 max-w-xl lg:order-1">
          <p
            data-flight="eyebrow"
            className="flex items-center gap-3 font-heading text-[11px] tracking-[0.36em] text-gold uppercase sm:mt-2"
          >
            <span aria-hidden className="h-px w-8 bg-gold/60" />
            FiveM Kotakita
          </p>

          <h1
            data-flight="wordmark"
            className="mt-4 text-[1.75rem] leading-[1.06] font-semibold tracking-[0.01em] text-gold sm:mt-3 sm:text-5xl md:text-[2.6rem] lg:mt-4 lg:text-[2.4rem] xl:text-[3.15rem] 2xl:text-[3.6rem]"
          >
            Jigokubara-Gumi.
          </h1>

          <p
            data-flight="motto"
            lang="ja"
            className="font-jp mt-3 text-[17px] leading-relaxed tracking-[0.14em] text-gold/100 sm:mt-4 sm:text-xs sm:tracking-[0.26em]"
          >
            美しいものは破壊的でもある
          </p>

          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:items-center lg:mt-8">
            <Link
              href="/login"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-gold px-6 text-sm font-semibold text-[#0b0614] transition-colors hover:bg-[#e3c04f] focus-visible:ring-3 focus-visible:ring-gold/40 focus-visible:outline-none"
            >
              Masuk
              <span aria-hidden>→</span>
            </Link>
            <Link
              href="/register"
              className="inline-flex h-11 items-center justify-center rounded-lg border border-gold/25 px-6 text-sm text-foreground transition-colors hover:border-gold/45 hover:text-gold focus-visible:ring-3 focus-visible:ring-gold/30 focus-visible:outline-none"
            >
              Daftar anggota
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
