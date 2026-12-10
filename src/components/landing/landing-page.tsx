"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  ChevronDown,
  ClipboardList,
  Coins,
  HandCoins,
  Lock,
  Menu,
  Package,
  ScrollText,
  ShieldCheck,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { GoldDivider } from "@/components/layout/gold-divider";
import { cn } from "@/lib/utils";
import { LandingBackground } from "./landing-background";
import { VaultCard } from "./vault-card";
import { Reveal } from "./reveal";
import { CountUp } from "./count-up";

const NAV_LINKS = [
  { href: "#fitur", label: "Fitur" },
  { href: "#alur", label: "Alur" },
  { href: "#peran", label: "Peran" },
];

const MARQUEE_ITEMS = [
  "Saldo terpisah",
  "Stok tidak bisa negatif",
  "Order tercatat",
  "Setoran diverifikasi",
  "Audit tidak berubah",
  "Akses sesuai izin",
];

const STATS = [
  {
    value: 2,
    suffix: "",
    label: "Brankas uang",
    caption: "Uang Putih & Merah, terpisah",
  },
  {
    value: 2,
    suffix: "",
    label: "Kategori barang",
    caption: "Disnaker & Haram",
  },
  {
    value: 100,
    suffix: "%",
    label: "Aksi sensitif tercatat",
    caption: "Pelaku, waktu, nilai",
  },
  {
    value: 0,
    suffix: "",
    label: "Perubahan tanpa jejak",
    caption: "Audit log insert-only",
  },
];

interface Feature {
  icon: LucideIcon;
  title: string;
  description: string;
}

const FEATURES: Feature[] = [
  {
    icon: Wallet,
    title: "Dua brankas uang",
    description:
      "Uang Putih dan Uang Merah punya saldo, riwayat, dan laporan sendiri. Satu transaksi tidak pernah menyentuh akun lain.",
  },
  {
    icon: Package,
    title: "Brankas barang",
    description:
      "Katalog Disnaker dan Haram lengkap dengan stok fisik, stok cadangan, ambang minimum, serta riwayat setiap pergerakan.",
  },
  {
    icon: ClipboardList,
    title: "Order & reservasi",
    description:
      "Stok dicadangkan begitu order masuk, jadi dua anggota tidak bisa memesan barang terakhir pada waktu yang sama.",
  },
  {
    icon: HandCoins,
    title: "Setoran wajib",
    description:
      "Aturan harian atau mingguan dengan target dan tenggat. Verifikasi menambah stok brankas sekaligus pendapatan anggota.",
  },
  {
    icon: Coins,
    title: "Pendapatan anggota",
    description:
      "Nilai setoran memakai snapshot harga setor. Setelah dibayar, catatan terkunci dan koreksi hanya lewat jejak audit.",
  },
  {
    icon: ScrollText,
    title: "Audit log permanen",
    description:
      "Setiap aksi sensitif menulis pelaku, waktu, nilai sebelum dan sesudah. Insert-only: tidak bisa diubah atau dihapus.",
  },
];

const STEPS = [
  {
    title: "Daftar",
    description:
      "Kirim identitas IC, username, dan email. Status awal selalu Menunggu.",
  },
  {
    title: "Diverifikasi",
    description:
      "Oyabun memeriksa pendaftaran dan menetapkan jabatan sebelum akses dibuka.",
  },
  {
    title: "Catat",
    description:
      "Transaksi, stok, order, dan setoran dicatat sesuai izin masing-masing jabatan.",
  },
  {
    title: "Diaudit",
    description:
      "Semua jejak tersimpan permanen dan siap diperiksa kapan pun dibutuhkan.",
  },
];

interface Role {
  name: string;
  kanji: string;
  tagline: string;
  points: string[];
  featured?: boolean;
}

const ROLES: Role[] = [
  {
    name: "Oyabun",
    kanji: "親分",
    tagline: "Otoritas tertinggi",
    featured: true,
    points: [
      "Menyetujui atau menolak anggota",
      "Menyetujui penarikan dana",
      "Mengubah jabatan & status",
      "Memegang seluruh permission",
    ],
  },
  {
    name: "Aniki",
    kanji: "兄貴",
    tagline: "Operasional",
    points: [
      "Kelola treasury & inventaris",
      "Verifikasi setoran & order",
      "Akses sesuai permission",
      "Tidak bisa menyetujui penarikan",
    ],
  },
  {
    name: "Anggota",
    kanji: "組員",
    tagline: "Anggota aktif",
    points: [
      "Lihat dashboard & pengumuman",
      "Buat order dan pantau status",
      "Kirim setoran wajib",
      "Lihat pendapatan sendiri",
    ],
  },
];

const GOLD_BUTTON =
  "group relative inline-flex h-12 items-center justify-center gap-2 overflow-hidden rounded-lg bg-gold px-7 text-sm font-semibold text-[#0b0614] shadow-[0_18px_40px_-18px_rgba(212,175,55,0.7)] transition-all hover:bg-[#e0bd4a] hover:shadow-[0_22px_50px_-16px_rgba(212,175,55,0.85)] focus-visible:ring-3 focus-visible:ring-gold/40 focus-visible:outline-none";

const OUTLINE_BUTTON =
  "inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-border/80 bg-white/[0.02] px-7 text-sm text-foreground transition-colors hover:border-gold/40 hover:bg-gold/[0.06] focus-visible:ring-3 focus-visible:ring-gold/30 focus-visible:outline-none";

function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-2 font-heading text-[10px] tracking-[0.34em] text-gold uppercase",
        className
      )}
    >
      <span aria-hidden className="size-1 rotate-45 bg-gold" />
      {children}
    </p>
  );
}

function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const progressRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let lastScrolled = false;

    const onScroll = () => {
      const y = window.scrollY;
      const nextScrolled = y > 16;
      if (nextScrolled !== lastScrolled) {
        lastScrolled = nextScrolled;
        setScrolled(nextScrolled);
      }

      const max =
        document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${
          max > 0 ? Math.min(y / max, 1) : 0
        })`;
      }
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-colors duration-500",
        scrolled || menuOpen
          ? "border-b border-gold/15 bg-[#0b0614]/95 backdrop-blur-xl"
          : "border-b border-transparent bg-transparent"
      )}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8 lg:h-[72px]">
        <Logo href="/" size={38} priority />

        <nav
          aria-label="Navigasi utama"
          className="hidden items-center gap-7 md:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="group relative py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {link.label}
              <span
                aria-hidden
                className="absolute inset-x-0 -bottom-0.5 h-px origin-left scale-x-0 bg-gradient-to-r from-gold/80 to-transparent transition-transform duration-300 group-hover:scale-x-100"
              />
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <Link
            href="/login"
            className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
          >
            Masuk
          </Link>
          <Link
            href="/register"
            className="group inline-flex h-9 items-center gap-1.5 rounded-lg bg-gold px-4 text-sm font-semibold text-[#0b0614] shadow-[0_10px_30px_-12px_rgba(212,175,55,0.6)] transition-all hover:bg-[#e0bd4a]"
          >
            Daftar
            <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          aria-label={menuOpen ? "Tutup menu" : "Buka menu"}
          className="inline-flex size-9 items-center justify-center rounded-lg border border-border/70 text-foreground transition-colors hover:border-gold/40 md:hidden"
        >
          {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      <span
        ref={progressRef}
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-px origin-left bg-gradient-to-r from-gold via-gold/70 to-transparent"
        style={{ transform: "scaleX(0)" }}
      />

      <div
        id="mobile-nav"
        className={cn(
          "overflow-hidden border-b border-gold/10 bg-[#0b0614]/95 backdrop-blur-xl transition-[max-height,opacity] duration-500 md:hidden",
          menuOpen ? "max-h-96 opacity-100" : "invisible max-h-0 opacity-0"
        )}
      >
        <nav aria-label="Navigasi seluler" className="space-y-1 px-5 py-4">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
            >
              {link.label}
            </a>
          ))}
          <div className="flex gap-2 pt-2">
            <Link
              href="/login"
              className="flex h-10 flex-1 items-center justify-center rounded-lg border border-border/80 text-sm text-foreground"
            >
              Masuk
            </Link>
            <Link
              href="/register"
              className="flex h-10 flex-1 items-center justify-center rounded-lg bg-gold text-sm font-semibold text-[#0b0614]"
            >
              Daftar
            </Link>
          </div>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <span
        aria-hidden
        className="pointer-events-none absolute top-40 left-1 hidden font-heading text-5xl tracking-[0.45em] text-gold/[0.07] select-none [writing-mode:vertical-rl] xl:block"
      >
        地獄原組
      </span>

      <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-5 pt-28 pb-16 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pt-36 lg:pb-24">
        <div className="max-w-2xl min-w-0">
          <div
            className="hero-rise inline-flex items-center gap-2 rounded-full border border-gold/25 bg-gold/[0.05] px-3 py-1 text-[10px] font-medium tracking-[0.24em] text-gold/90 uppercase"
            style={{ animationDelay: "0ms" }}
          >
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-gold/60" />
              <span className="relative inline-flex size-1.5 rounded-full bg-gold" />
            </span>
            FiveM Kotakita · Internal
          </div>

          <h1 className="mt-6 text-[clamp(1.9rem,8.2vw,3.75rem)] leading-[1.05] font-semibold">
            <span
              className="hero-rise block text-foreground"
              style={{ animationDelay: "90ms" }}
            >
              Buku catatan resmi
            </span>
            <span
              className="hero-rise gold-shimmer mt-2 block pb-2"
              style={{ animationDelay: "200ms" }}
            >
              Jigokubara-Gumi.
            </span>
          </h1>

          <p
            className="hero-rise mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
            style={{ animationDelay: "320ms" }}
          >
            Brankas uang, brankas barang, order, setoran, dan pendapatan
            anggota — tercatat rapi dalam satu tempat yang transparan dan bisa
            diaudit.
          </p>

          <div
            className="hero-rise mt-8 flex flex-col gap-3 sm:flex-row"
            style={{ animationDelay: "420ms" }}
          >
            <Link href="/login" className={GOLD_BUTTON}>
              <span
                aria-hidden
                className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/50 to-transparent transition-transform duration-700 group-hover:translate-x-full"
              />
              <Lock className="relative size-4" />
              <span className="relative">Masuk ke Brankas</span>
              <ArrowRight className="relative size-4 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
            <a href="#fitur" className={OUTLINE_BUTTON}>
              Jelajahi fitur
              <ChevronDown className="size-4 text-gold" />
            </a>
          </div>

          <div
            className="hero-rise mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-muted-foreground"
            style={{ animationDelay: "520ms" }}
          >
            {["Oyabun", "Aniki", "Anggota"].map((role) => (
              <span key={role} className="inline-flex items-center gap-2">
                <span aria-hidden className="size-1 rotate-45 bg-gold/60" />
                {role}
              </span>
            ))}
            <span aria-hidden className="hidden h-3 w-px bg-border sm:block" />
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-gold/80" />
              Akses hanya untuk anggota aktif
            </span>
          </div>
        </div>

        <div
          className="hero-rise relative mx-auto w-full min-w-0 max-w-md lg:max-w-none"
          style={{ animationDelay: "360ms" }}
        >
          <VaultCard />
        </div>
      </div>

      <a
        href="#statistik"
        aria-label="Gulir ke bagian statistik"
        className="mx-auto mb-10 hidden w-fit flex-col items-center gap-2 text-[10px] tracking-[0.3em] text-muted-foreground/70 uppercase transition-colors hover:text-gold sm:flex"
      >
        Gulir
        <span className="flex h-9 w-5 items-start justify-center rounded-full border border-border/80 p-1">
          <span className="h-1.5 w-1 animate-bounce rounded-full bg-gold/70" />
        </span>
      </a>
    </section>
  );
}

function Marquee() {
  return (
    <div className="relative overflow-hidden border-y border-gold/15 bg-[#0c0717]/70 py-3">
      <div className="marquee-track flex w-max items-center">
        {[0, 1].map((copy) => (
          <div
            key={copy}
            className="flex items-center"
            aria-hidden={copy === 1}
          >
            {MARQUEE_ITEMS.map((item) => (
              <span
                key={`${copy}-${item}`}
                className="flex items-center gap-6 pr-6 font-heading text-[10px] tracking-[0.32em] whitespace-nowrap text-gold/55 uppercase"
              >
                {item}
                <span
                  aria-hidden
                  className="size-1 rotate-45 border border-gold/40 bg-gold/20"
                />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Stats() {
  return (
    <section id="statistik" className="scroll-mt-24 px-5 py-14 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 rounded-xl border border-gold/15 bg-[#0e0819]/60 px-6 py-8 sm:px-10 lg:grid-cols-4 lg:gap-4">
          {STATS.map((stat, index) => (
            <Reveal key={stat.label} delay={index * 80}>
              <div className="relative pl-4">
                <span
                  aria-hidden
                  className="absolute top-1 left-0 h-9 w-px bg-gradient-to-b from-gold/70 to-transparent"
                />
                <p className="font-heading text-3xl text-gold sm:text-4xl">
                  <CountUp
                    value={stat.value}
                    suffix={stat.suffix}
                    minDigits={stat.value === 0 ? 1 : 2}
                  />
                </p>
                <p className="mt-1.5 text-sm font-medium text-foreground">
                  {stat.label}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {stat.caption}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section
      id="fitur"
      className="scroll-mt-24 px-5 py-16 sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-6xl">
        <Reveal className="max-w-2xl">
          <SectionLabel>Fitur</SectionLabel>
          <h2 className="mt-4 text-balance text-3xl leading-tight sm:text-4xl">
            Semua yang dibutuhkan untuk menjaga catatan tetap lurus.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Dirancang untuk alur kerja organisasi roleplay: cepat dicatat,
            ketat dijaga, dan mudah diperiksa ulang.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature, index) => (
            <Reveal key={feature.title} delay={(index % 3) * 90} className="h-full">
              <article className="group relative h-full overflow-hidden rounded-xl border border-border/70 bg-[#120a20]/70 p-6 transition-all duration-500 hover:-translate-y-1 hover:border-gold/40 hover:shadow-[0_28px_70px_-34px_rgba(212,175,55,0.4)]">
                <div
                  aria-hidden
                  className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full bg-primary/25 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100"
                />
                <span className="font-heading text-[10px] tracking-[0.3em] text-gold/40">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="mt-4 flex size-11 items-center justify-center rounded-lg border border-gold/25 bg-gold/[0.06] text-gold transition-colors duration-500 group-hover:bg-gold/[0.12]">
                  <feature.icon className="size-5" />
                </div>
                <h3 className="mt-4 text-lg text-foreground">{feature.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {feature.description}
                </p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Flow() {
  return (
    <section
      id="alur"
      className="relative scroll-mt-24 overflow-hidden border-y border-gold/10 bg-[#0c0717]/60 px-5 py-16 sm:px-8 lg:py-24"
    >
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <SectionLabel>Alur</SectionLabel>
          <h2 className="mt-4 text-balance text-3xl leading-tight sm:text-4xl">
            Dari pendaftaran sampai diaudit.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Empat langkah yang sama untuk setiap anggota, tanpa jalan pintas.
          </p>
        </Reveal>

        <div className="relative mt-14 grid gap-9 lg:grid-cols-4 lg:gap-6">
          <div
            aria-hidden
            className="timeline-line absolute top-6 right-0 left-0 hidden h-px lg:block"
          />
          {STEPS.map((step, index) => (
            <Reveal key={step.title} delay={index * 110} className="relative">
              <div className="flex items-center gap-4 lg:block">
                <span className="relative z-10 flex size-12 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-[#0c0717] font-heading text-sm text-gold shadow-[0_0_0_6px_rgba(12,7,23,1)]">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="text-lg text-foreground lg:mt-5">
                  {step.title}
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground lg:pr-6">
                {step.description}
              </p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Roles() {
  return (
    <section id="peran" className="scroll-mt-24 px-5 py-16 sm:px-8 lg:py-24">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto max-w-2xl text-center">
          <SectionLabel>Peran</SectionLabel>
          <h2 className="mt-4 text-balance text-3xl leading-tight sm:text-4xl">
            Tiga peran, satu catatan.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Setiap tindakan mengikuti jabatan dan izinnya. Menyembunyikan tombol
            bukan pengaman — keputusan tetap diperiksa di server.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {ROLES.map((role, index) => (
            <Reveal key={role.name} delay={index * 100} className="h-full">
              <article
                className={cn(
                  "relative h-full overflow-hidden rounded-2xl border p-6 sm:p-7",
                  role.featured
                    ? "border-gold/40 bg-gradient-to-b from-gold/[0.08] to-[#120a20]/85 shadow-[0_34px_90px_-46px_rgba(212,175,55,0.5)]"
                    : "border-border/70 bg-[#120a20]/60"
                )}
              >
                {role.featured ? (
                  <span className="absolute top-5 right-5 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-[9px] tracking-[0.2em] text-gold uppercase">
                    Tertinggi
                  </span>
                ) : null}
                <span
                  aria-hidden
                  className="font-heading text-4xl text-gold/20 select-none"
                >
                  {role.kanji}
                </span>
                <h3 className="mt-3 text-xl text-gold">{role.name}</h3>
                <p className="mt-1 text-[10px] tracking-[0.24em] text-muted-foreground uppercase">
                  {role.tagline}
                </p>
                <ul className="mt-5 space-y-2.5">
                  {role.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-2 text-sm text-muted-foreground"
                    >
                      <BadgeCheck className="mt-0.5 size-3.5 shrink-0 text-gold/80" />
                      {point}
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Quote() {
  return (
    <section className="relative overflow-hidden px-5 py-14 sm:px-8">
      <div className="mx-auto max-w-3xl text-center">
        <Reveal>
          <p
            aria-hidden
            className="font-heading text-4xl text-gold/25 select-none sm:text-5xl"
          >
            義理と人情
          </p>
          <p className="mt-4 font-heading text-lg text-foreground sm:text-xl">
            Kewajiban dan perasaan.
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Dicatat, bukan dilupakan.
          </p>
          <GoldDivider className="mx-auto mt-8 max-w-xs" />
        </Reveal>
      </div>
    </section>
  );
}

function CallToAction() {
  return (
    <section className="px-5 pb-20 sm:px-8 lg:pb-28">
      <Reveal className="mx-auto max-w-6xl">
        <div className="relative overflow-hidden rounded-2xl p-px">
          <div
            aria-hidden
            className="animate-spin-slow absolute -inset-[120%] bg-[conic-gradient(from_0deg,transparent_0deg,rgba(212,175,55,0.55)_35deg,transparent_80deg,transparent_180deg,rgba(124,58,237,0.55)_230deg,transparent_280deg)]"
          />
          <div className="relative overflow-hidden rounded-[15px] bg-[#0f0819] px-6 py-12 text-center sm:px-12 sm:py-16">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.05]"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-primary/25 blur-3xl"
            />
            <div className="relative">
              <SectionLabel className="justify-center">Akses</SectionLabel>
              <h2 className="mx-auto mt-4 max-w-2xl text-balance text-3xl leading-tight sm:text-4xl">
                Gerbang hanya terbuka bagi yang tercatat.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
                Daftarkan identitas IC-mu. Oyabun akan memeriksa dan membuka
                akses ke brankas organisasi.
              </p>
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Link href="/register" className={GOLD_BUTTON}>
                  <span
                    aria-hidden
                    className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/50 to-transparent transition-transform duration-700 group-hover:translate-x-full"
                  />
                  <span className="relative">Daftar sebagai anggota</span>
                  <ArrowUpRight className="relative size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </Link>
                <Link href="/login" className={OUTLINE_BUTTON}>
                  Sudah punya akun? Masuk
                </Link>
              </div>
            </div>
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="relative z-10 border-t border-gold/10 bg-[#090411]/80 px-5 py-12 sm:px-8">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <Logo href="/" size={40} />
          <p className="mt-4 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Buku catatan resmi organisasi Jigokubara-Gumi untuk server FiveM
            Kotakita. Semua nilai adalah uang in-game; tidak ada pembayaran uang
            sungguhan.
          </p>
        </div>

        <div>
          <p className="font-heading text-[10px] tracking-[0.3em] text-gold/70 uppercase">
            Navigasi
          </p>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="transition-colors hover:text-gold"
                >
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <Link href="/login" className="transition-colors hover:text-gold">
                Masuk
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <p className="font-heading text-[10px] tracking-[0.3em] text-gold/70 uppercase">
            Organisasi
          </p>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>
              <Link
                href="/register"
                className="transition-colors hover:text-gold"
              >
                Pendaftaran anggota
              </Link>
            </li>
            <li>
              <a href="#peran" className="transition-colors hover:text-gold">
                Jabatan & izin
              </a>
            </li>
            <li>
              <a href="#fitur" className="transition-colors hover:text-gold">
                Modul administrasi
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="mx-auto mt-10 flex max-w-6xl flex-col gap-2 border-t border-border/60 pt-6 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>© Jigokubara-Gumi · FiveM Kotakita</p>
        <p>Lingkungan internal · Dibangun untuk auditabilitas.</p>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div className="relative flex min-h-svh min-w-0 flex-col overflow-x-clip">
      <LandingBackground />
      <SiteHeader />
      <main className="relative z-10 flex-1">
        <Hero />
        <Marquee />
        <Stats />
        <Features />
        <Flow />
        <Roles />
        <Quote />
        <CallToAction />
      </main>
      <SiteFooter />
    </div>
  );
}
