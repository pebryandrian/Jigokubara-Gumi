import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { BrandLockup } from "@/components/layout/brand-lockup";
import { KotakitaLogo } from "@/components/layout/kotakita-logo";
import { AuthFormFrame } from "@/components/auth/auth-form-frame";

export const metadata: Metadata = {
  title: "Akses",
};

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-gold/15 bg-[#0f0819] lg:flex lg:flex-col">
        {/* Lambang sebagai latar panel: titik tujuan penerbangan dari beranda.
            `data-flight` dibaca `BrandFlight` untuk mengukur kotaknya. */}
        <Image
          src="/images/jigokubara-logo.webp"
          alt=""
          aria-hidden
          fill
          priority
          unoptimized
          data-flight="emblem"
          sizes="(min-width: 1024px) 55vw, 0px"
          className="pointer-events-none object-cover object-[62%_center] opacity-[0.34]"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.55) 38%, black 82%), linear-gradient(to bottom, black 45%, transparent 96%)",
            maskComposite: "intersect",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.55) 38%, black 82%), linear-gradient(to bottom, black 45%, transparent 96%)",
            WebkitMaskComposite: "source-in",
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0f0819] via-[#0f0819]/70 to-transparent" />
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.06]" />
        <div className="pointer-events-none absolute -top-32 -left-32 size-96 rounded-full bg-primary/20 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-0 size-80 rounded-full bg-gold/8 blur-3xl" />

        <div className="relative flex h-svh flex-col gap-8 overflow-y-auto p-10 xl:p-12">
          {/* Identitas organisasi: titik tujuan penerbangan dari beranda. */}
          <BrandLockup href="/" dataFlight="brandmark" priority />

          {/* Gema judul beranda: garis pendek, label kecil, lalu nama
              organisasi sebagai satu baris emas. Ukuran memakai lebar
              pandang karena panel kiri selalu ~51% layar, jadi judul tetap
              satu baris dari 1024px sampai layar ultra-lebar. */}
          <div className="my-auto max-w-none">
            <p
              data-flight="eyebrow"
              className="flex items-center gap-3.5 font-heading text-[11px] tracking-[0.36em] text-gold uppercase"
            >
              <span aria-hidden className="h-px w-11 shrink-0 bg-gold/60" />
              FiveM Kotakita
            </p>
            <h1
              data-flight="wordmark"
              className="mt-6 text-[min(4.15vw,5.25rem)] leading-[1.02] font-semibold tracking-[0.01em] whitespace-nowrap text-gold"
            >
              Jigokubara-Gumi.
            </h1>
            <p
              data-flight="motto"
              lang="ja"
              className="font-jp mt-5 text-[13px] leading-relaxed tracking-[0.3em] text-gold/85"
            >
              美しいものは破壊的でもある
            </p>
          </div>
        </div>
      </aside>

      {/* `z-10` menaruh seluruh kolom form di atas lapisan identitas yang
          melayang. Lambang beranda berangkat persis dari tempat kartu form
          berdiri, jadi tanpa ini gambar terang itu melintas menimpa form.
          Dengan begitu ia lewat di belakang kartu. */}
      <main className="relative z-10 flex flex-col px-5 py-8 sm:px-10 sm:py-10 xl:py-12">
        {/* Selubung tipis: pola seigaiha dari body tetap terasa sebagai
            tekstur, tetapi tidak boleh bersaing dengan kartu form. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden bg-[#0b0614]/80 lg:block"
        />
        {/* Pendar emas tipis di belakang kartu form agar kartu terasa
            duduk di atas panggung, bukan menempel di latar datar. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(62%_48%_at_50%_46%,rgba(224,188,71,0.075),transparent_72%)] lg:block"
        />
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.025] lg:hidden" />

        <div className="relative flex items-center justify-between gap-4 lg:hidden">
          <BrandLockup href="/" priority />
          <div className="flex items-center gap-3 sm:gap-5">
            <span
              aria-hidden
              className="hidden h-9 w-px bg-gradient-to-b from-transparent via-gold/25 to-transparent sm:block"
            />
            <KotakitaLogo priority />
          </div>
        </div>

        {/* Di layar lebar logo Kotakita duduk di kanan atas kolom form,
            sejajar dengan lambang Jigokubara di panel kiri. Baris ini ikut
            alur tata letak, jadi kartu form tidak pernah menimpanya. */}
        <div className="relative hidden shrink-0 items-center justify-end lg:flex">
          {/* Tinggi disamakan dengan kotak lambang Jigokubara (44px) agar
              tepi atas dan bawah keduanya benar-benar sejajar. */}
          <span data-flight="kotakita" className="flex items-center">
            <KotakitaLogo priority className="lg:h-11" />
          </span>
        </div>

        <div className="relative flex flex-1 items-center justify-center py-8">
          {/* Bingkai ini membesar di halaman pendaftaran dan mengecil kembali
              di halaman masuk; ukurannya dianimasikan halus oleh
              `AuthFormFrame`. */}
          <AuthFormFrame>
            {children}
            <p className="mt-8 flex flex-col items-center gap-2 text-center text-xs text-muted-foreground">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-gold/80 transition-colors hover:text-gold"
              >
                ← Kembali ke beranda
              </Link>
              <span>
                Lingkungan internal · Hanya untuk anggota Jigokubara-Gumi
              </span>
            </p>
          </AuthFormFrame>
        </div>
      </main>
    </div>
  );
}
