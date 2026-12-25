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

const EMBERS = [
  { left: "6%", top: "92%", delay: "0s", duration: "26s" },
  { left: "17%", top: "84%", delay: "-7s", duration: "31s" },
  { left: "31%", top: "95%", delay: "-14s", duration: "24s" },
  { left: "44%", top: "88%", delay: "-4s", duration: "34s" },
  { left: "58%", top: "96%", delay: "-18s", duration: "28s" },
  { left: "71%", top: "86%", delay: "-11s", duration: "33s" },
  { left: "84%", top: "93%", delay: "-21s", duration: "25s" },
  { left: "94%", top: "82%", delay: "-3s", duration: "36s" },
];

export default function HomePage() {
  return (
    <div className="relative isolate flex min-h-svh flex-col overflow-x-clip">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0b0614]"
      >
        <div className="anim-drift absolute -top-[35%] -left-[20%] size-[75vw] rounded-full bg-primary/20 blur-[130px]" />
        <div
          className="anim-drift absolute -right-[18%] -bottom-[38%] size-[60vw] rounded-full bg-gold/[0.07] blur-[150px]"
          style={{ animationDelay: "-11s", animationDuration: "32s" }}
        />
        <div
          className="absolute inset-0 opacity-70"
          style={{
            backgroundImage: "url('/images/seigaiha.svg')",
            backgroundSize: "108px 54px",
            maskImage:
              "radial-gradient(ellipse 70% 60% at 50% 45%, black, transparent 78%)",
            WebkitMaskImage:
              "radial-gradient(ellipse 70% 60% at 50% 45%, black, transparent 78%)",
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0b0614] via-[#0b0614]/20 to-[#0b0614]" />
        {EMBERS.map((ember) => (
          <span
            key={ember.left}
            className="anim-ember absolute size-[3px] rounded-full bg-gold/70 shadow-[0_0_8px_1px_rgba(212,175,55,0.35)]"
            style={{
              left: ember.left,
              top: ember.top,
              animationDelay: ember.delay,
              animationDuration: ember.duration,
            }}
          />
        ))}
      </div>

      <header className="relative mx-auto w-full max-w-7xl px-5 sm:px-8 2xl:max-w-[88rem]">
        <div className="flex items-center justify-between gap-4 py-5 lg:py-6">
          {/* Identitas organisasi: titik awal penerbangan ke panel halaman
              akses. Bentuknya sama persis di kedua halaman. */}
          <BrandLockup dataFlight="brandmark" priority />
          <div className="flex items-center gap-3 sm:gap-5">
            <span
              aria-hidden
              className="hidden h-9 w-px bg-gradient-to-b from-transparent via-gold/25 to-transparent sm:block"
            />
            {/* Logo server: titik awal penerbangan ke kanan atas kolom form. */}
            <span data-flight="kotakita" className="flex items-center">
              <KotakitaLogo priority className="lg:h-11" />
            </span>
          </div>
        </div>
        <div className="absolute inset-x-5 bottom-0 h-px overflow-hidden bg-border/50 sm:inset-x-8">
          <span className="anim-scan block h-px w-1/4 bg-gradient-to-r from-transparent via-gold/70 to-transparent" />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-7xl flex-1 content-center items-center gap-5 px-5 pt-4 pb-8 sm:gap-10 sm:px-8 sm:pt-6 sm:pb-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-12 lg:py-5 xl:gap-16 xl:py-8 2xl:max-w-[88rem]">
        <div className="relative order-1 flex items-center justify-center lg:order-2 lg:pb-0">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="anim-turn size-[min(80vw,540px)] rounded-full bg-[conic-gradient(from_0deg,rgba(212,175,55,0.2),transparent_28%,transparent_52%,rgba(124,58,237,0.3),transparent_82%)] blur-3xl" />
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className="size-[min(60vw,400px)] rounded-full bg-gold/10 blur-[80px]" />
          </div>

          {/* Lambang besar: titik awal penerbangan ke panel halaman akses.
              `data-flight` ada di pembungkus — bukan di gambar — supaya kurung
              sudutnya ikut terbang dan ikut disembunyikan. */}
          <div
            data-flight="emblem"
            className="anim-float relative w-[min(44vw,200px)] sm:w-[min(50vw,300px)] md:w-[min(28vw,300px)] lg:w-[min(30vw,320px)] xl:w-full xl:max-w-[420px] 2xl:max-w-[500px]"
          >
            <Image
              src="/images/jigokubara-logo.webp"
              alt="Lambang Jigokubara-Gumi"
              width={1024}
              height={1181}
              priority
              unoptimized
              sizes="(min-width: 1280px) 420px, (min-width: 768px) 300px, 50vw"
              className="h-auto w-full object-contain drop-shadow-[0_40px_60px_rgba(0,0,0,0.55)]"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute -top-2 -left-2 size-6 border-t border-l border-gold/45"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute -top-2 -right-2 size-6 border-t border-r border-gold/45"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute -bottom-2 -left-2 size-6 border-b border-l border-gold/45"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute -right-2 -bottom-2 size-6 border-r border-b border-gold/45"
            />
          </div>
        </div>

        <div className="relative order-2 max-w-xl lg:order-1">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-5 -left-6 hidden size-8 border-t border-l border-gold/40 lg:block"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-8 -bottom-5 hidden size-8 border-r border-b border-gold/40 lg:block"
          />
          <p
            data-flight="eyebrow"
            className="fade-up flex items-center gap-3 font-heading text-[11px] tracking-[0.36em] text-gold uppercase sm:mt-2"
          >
            <span aria-hidden className="anim-draw h-px w-8 bg-gold/60" />
            FiveM Kotakita
          </p>

          <h1
            data-flight="wordmark"
            className="fade-up mt-4 text-[1.75rem] leading-[1.06] font-semibold tracking-[0.01em] text-gold sm:mt-3 sm:text-5xl md:text-[2.6rem] lg:mt-4 lg:text-[2.4rem] xl:text-[3.15rem] 2xl:text-[3.6rem]"
            style={{ animationDelay: "90ms" }}
          >
            Jigokubara-Gumi.
          </h1>

          <p
            data-flight="motto"
            lang="ja"
            className="fade-up font-jp mt-3 text-[17px] leading-relaxed tracking-[0.14em] text-gold/100 sm:mt-4 sm:text-xs sm:tracking-[0.26em]"
            style={{ animationDelay: "170ms" }}
          >
            美しいものは破壊的でもある
          </p>

          <div
            className="fade-up mt-7 flex flex-col gap-2.5 sm:flex-row sm:items-center lg:mt-8"
            style={{ animationDelay: "200ms" }}
          >
            <Link
              href="/login"
              className="hover-lift group inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-gold px-6 text-sm font-semibold text-[#0b0614] shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_14px_30px_-14px_rgba(212,175,55,0.55)] transition-colors hover:bg-[#e3c04f] focus-visible:ring-3 focus-visible:ring-gold/40 focus-visible:outline-none"
            >
              Masuk
              <span
                aria-hidden
                className="transition-transform duration-300 group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
            <Link
              href="/register"
              className="hover-lift inline-flex h-11 items-center justify-center rounded-lg border border-gold/20 bg-white/[0.02] px-6 text-sm text-foreground transition-colors hover:border-gold/45 hover:bg-gold/[0.06] hover:text-gold focus-visible:ring-3 focus-visible:ring-gold/30 focus-visible:outline-none"
            >
              Daftar anggota
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
