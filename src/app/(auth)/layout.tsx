import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { KotakitaLogo } from "@/components/layout/kotakita-logo";

export const metadata: Metadata = {
  title: "Akses",
};

const PANEL_FACTS = [
  { label: "Jabatan", value: "Oyabun · Aniki" },
  { label: "Prinsip", value: "Tercatat & auditabel" },
  { label: "Akses", value: "Sesuai izin" },
] as const;

export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-gold/15 bg-[#0f0819] lg:flex lg:flex-col">
        <Image
          src="/images/jigokubara-logo.png"
          alt=""
          aria-hidden
          fill
          priority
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

        <div className="relative flex h-svh flex-col justify-between gap-8 overflow-y-auto p-10 xl:p-12">
          <div className="flex shrink-0 items-center gap-3.5">
            <Logo href="/" size={44} priority showText={false} />
            <div className="flex min-w-0 flex-col">
              <span className="font-heading text-[15px] leading-none font-semibold tracking-[0.2em] text-gold uppercase">
                Jigokubara
              </span>
              <span className="mt-1.5 text-[9px] leading-none tracking-[0.18em] text-muted-foreground uppercase">
                Administrasi Organisasi
              </span>
            </div>
          </div>

          {/* Gema judul beranda: garis pendek, label kecil, lalu nama
              organisasi sebagai satu baris emas. Ukuran memakai lebar
              pandang karena panel kiri selalu ~51% layar, jadi judul tetap
              satu baris dari 1024px sampai layar ultra-lebar. */}
          <div className="max-w-none">
            <p className="flex items-center gap-3.5 font-heading text-[10px] tracking-[0.36em] text-gold uppercase">
              <span aria-hidden className="h-px w-11 shrink-0 bg-gold/60" />
              FiveM Kotakita
            </p>
            <h1 className="mt-6 text-[min(4.15vw,5.25rem)] leading-[1.02] font-semibold tracking-[0.01em] whitespace-nowrap text-gold">
              Jigokubara-Gumi.
            </h1>
            <p
              lang="ja"
              className="font-jp mt-5 text-[13px] leading-relaxed tracking-[0.3em] text-gold/85"
            >
              美しいものは破壊的でもある
            </p>
          </div>

          <dl className="grid shrink-0 grid-cols-3 gap-4 border-t border-border/60 pt-6">
            {PANEL_FACTS.map((fact) => (
              <div key={fact.label} className="space-y-1">
                <dt className="text-[10px] tracking-[0.24em] text-gold/70 uppercase">
                  {fact.label}
                </dt>
                <dd className="text-xs font-medium text-foreground">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>

      <main className="relative flex flex-col px-5 py-8 sm:px-10 sm:py-10 xl:py-12">
        {/* Selubung tipis: pola seigaiha dari body tetap terasa sebagai
            tekstur, tetapi tidak boleh bersaing dengan kartu form. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 hidden bg-[#0b0614]/80 lg:block"
        />
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.025] lg:hidden" />

        <div className="relative flex items-center justify-between gap-4 lg:hidden">
          <Logo href="/" size={44} priority showText={false} />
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
          <KotakitaLogo priority className="lg:h-11" />
        </div>

        <div className="relative flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-md">
            {children}
            <p className="mt-8 flex flex-col items-center gap-2 text-center text-[11px] text-muted-foreground">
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
          </div>
        </div>
      </main>
    </div>
  );
}
