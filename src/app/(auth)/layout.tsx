import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { GoldDivider } from "@/components/layout/gold-divider";

export const metadata: Metadata = {
  title: "Akses",
};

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
          className="pointer-events-none object-cover object-[62%_center] opacity-[0.22]"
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
          <div className="shrink-0">
            <Logo href="/" size={56} priority />
          </div>

          <div className="max-w-lg space-y-6">
            <p className="font-heading text-[10px] tracking-[0.42em] text-gold uppercase">
              FiveM Kotakita
            </p>
            <h1 className="text-balance text-4xl leading-tight font-semibold text-foreground">
              Buku catatan resmi
              <span className="mt-2 block text-gold">Jigokubara-Gumi.</span>
            </h1>
            <GoldDivider className="max-w-xs" />
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              Setiap transaksi, perpindahan barang, dan serah terima dilakukan
              secara manual di dalam game. Situs ini menjaga catatannya tetap
              rapi, transparan, dan dapat diaudit.
            </p>
          </div>

          <div className="grid shrink-0 grid-cols-3 gap-4 border-t border-border/60 pt-6">
            {[
              { label: "Jabatan", value: "Oyabun · Aniki" },
              { label: "Prinsip", value: "Tercatat & auditabel" },
              { label: "Akses", value: "Sesuai izin" },
            ].map((item) => (
              <div key={item.label} className="space-y-1">
                <p className="text-[10px] tracking-[0.24em] text-muted-foreground uppercase">
                  {item.label}
                </p>
                <p className="text-xs font-medium text-foreground">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </div>
      </aside>

      <main className="relative flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.025] lg:hidden" />
        <div className="relative w-full max-w-md">
          <div className="mb-8 flex flex-col items-center gap-3 text-center lg:hidden">
            <Logo href="/" size={64} priority />
          </div>
          {children}
          <p className="mt-8 flex flex-col items-center gap-2 text-center text-[11px] text-muted-foreground">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-gold/80 transition-colors hover:text-gold"
            >
              ← Kembali ke beranda
            </Link>
            <span>Lingkungan internal · Hanya untuk anggota Jigokubara-Gumi</span>
          </p>
        </div>
      </main>
    </div>
  );
}