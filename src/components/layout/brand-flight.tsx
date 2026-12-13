"use client";

import { motion } from "motion/react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { BrandLockup } from "@/components/layout/brand-lockup";

/**
 * Mengubah warna hasil `getComputedStyle` menjadi `rgb()`/`rgba()`.
 *
 * Tailwind v4 membangkitkan warna transparan seperti `text-gold/85` sebagai
 * `color-mix(in oklab, ...)`, dan `getComputedStyle` mengembalikannya dalam
 * bentuk `oklab(...)`. Motion hanya bisa menganimasikan warna rgb/rgba, jadi
 * tanpa normalisasi ini animasi warna dilewati dan peramban mencatat
 * peringatan "not an animatable color".
 */
let colorProbe: CanvasRenderingContext2D | null | undefined;

function animatableColor(value: string): string {
  if (!value) return value;
  if (!/^(?:oklab|oklch|lab|lch|color|color-mix)\(/i.test(value)) return value;

  if (colorProbe === undefined) {
    colorProbe =
      typeof document === "undefined"
        ? null
        : document.createElement("canvas").getContext("2d");
  }

  if (!colorProbe) return value;

  colorProbe.fillStyle = "#000000";
  colorProbe.fillStyle = value;
  return colorProbe.fillStyle;
}

/**
 * Identitas Jigokubara yang terbang antarhalaman.
 *
 * Enam elemen berpindah tempat antara beranda dan halaman akses:
 *
 * - `emblem` — lambang besar di kanan beranda menjadi latar panel kiri.
 * - `brandmark` — lambang + nama organisasi di kiri atas header.
 * - `eyebrow` — label "FiveM Kotakita" beserta garis emas di depannya.
 * - `wordmark` — judul emas "Jigokubara-Gumi." yang ukurannya berbeda.
 * - `motto` — aksara Jepang di bawah judul, ukurannya berbeda.
 * - `kotakita` — logo server di kanan atas, bergeser ke kanan atas kolom form.
 *
 * Cara kerjanya: setiap elemen bertanda `data-flight="nama"`. Saat tautan
 * diklik, kotak asal keenam elemen diukur. Begitu halaman tujuan tampil,
 * kotak tujuannya diukur, lalu satu lapisan melayang per elemen meluncur dari
 * kotak asal ke kotak tujuan. Elemen asli di halaman tujuan disembunyikan
 * selama itu, lalu ditampilkan lagi pada frame yang sama saat lapisan dilepas
 * — jadi tidak pernah ada dua salinan yang terlihat.
 *
 * Lambang memakai dua wajah karena tampilannya berubah (gambar utuh di beranda,
 * terpotong dan diredupkan di panel). Elemen lain tampil sama di kedua halaman,
 * jadi cukup satu wajah yang ikut membesar/mengecil atau sekadar bergeser.
 *
 * Gerak ini sengaja tidak dimatikan oleh `prefers-reduced-motion`: ia satu-
 * satunya penanda perpindahan halaman, dan tanpa itu klik Masuk/Daftar
 * terbaca seperti halaman berganti mendadak. Efek berulang seperti denyut dan
 * kilau tetap dimatikan lewat `globals.css`.
 */

type Rect = { x: number; y: number; width: number; height: number };

type FlightName =
  | "emblem"
  | "brandmark"
  | "wordmark"
  | "eyebrow"
  | "motto"
  | "kotakita";

/** Elemen yang terbang sebagai teks: ukuran huruf dan jarak hurufnya berbeda. */
const TEXT_NAMES = new Set<FlightName>(["wordmark", "eyebrow", "motto"]);

interface Source {
  rect: Rect;
  /** Metrik teks asal, untuk elemen teks. */
  fontSize?: number;
  letterSpacing?: number;
  color?: string;
  /** Lebar garis hias di depan label, kalau elemennya punya. */
  ruleWidth?: number;
  /** Jarak antara garis itu dan teksnya. */
  ruleGap?: number;
}

interface TextFlight {
  value: string;
  style: CSSProperties;
  fromSize: number;
  fromLeading: number;
  toSize: number;
  toLeading: number;
  fromSpacing: string;
  toSpacing: string;
  fromColor: string;
  toColor: string;
  /** Garis emas pendek yang mengapit label "FiveM Kotakita". */
  rule?: {
    from: number;
    to: number;
    color: string;
    fromGap: number;
    toGap: number;
  };
}

interface Leg {
  name: FlightName;
  from: Rect;
  to: Rect;
  text?: TextFlight;
  image?: string;
  /** Halaman asal beranda (lambang tampil besar) atau panel akses. */
  fromLanding?: boolean;
  /** Halaman tujuan beranda atau panel akses. */
  toLanding?: boolean;
}

const EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];
const DURATION = 0.78;

/* Lambang berangkat dari kotak yang di halaman akses justru ditempati kartu
   form. Dengan kurva biasa yang lambat di awal, ia diam cukup lama di atas
   kartu itu — terlihat seperti gambar nyasar menimpa form. Kurva ini langsung
   bergerak: lambang cepat lepas dari kartu, lalu melambat saat masuk panel. */
const EMBLEM_EASE: [number, number, number, number] = [0.32, 0, 0.3, 1];

/** Lama silang-pudar antarwajah lambang. Keduanya memudar bersamaan dan saling
    melengkapi, jadi jumlah opasitasnya tetap mendekati satu — lambang tidak
    pernah tampak hilang di tengah jalan, hanya berganti dari terang-utuh ke
    redup-terpotong (atau sebaliknya). Kartu form di halaman akses berada di
    atas lapisan ini, jadi wajah terang yang lewat tidak menimpanya. */
const FACE_FADE = 0.32;

/* Elemen asli di halaman tujuan disembunyikan selama identitas melayang,
   supaya tidak tampil dua kali. */
const HIDE_ATTRIBUTE = "flightHide";

const EMBLEM_SRC = "/images/jigokubara-logo.webp";

/* Rute yang punya identitas lengkap. Rute lain — dasbor, misalnya — tidak,
   jadi penerbangan tidak dijalankan sama sekali. */
const BRAND_ROUTES = new Set([
  "/",
  "/login",
  "/register",
  "/pending",
  "/lupa-sandi",
  "/atur-ulang-sandi",
  "/auth-error",
]);

/* Potongan dan mask yang sama dengan latar panel kiri, dengan satu penyesuaian:
   di halaman akses lambang masih ditimpa gradasi gelap, sehingga bagian
   kirinya praktis tak terlihat. Gradasi itu tidak dibawa lapisan melayang
   (ia akan menutupi teks panel), jadi efeknya ditaruh di mask ini — bagian
   kiri dibuat lebih transparan supaya hasil akhirnya sama. */
const PANEL_MASK =
  "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.17) 38%, black 82%), linear-gradient(to bottom, black 45%, transparent 96%)";

const PANEL_MASK_STYLE = {
  maskImage: PANEL_MASK,
  WebkitMaskImage: PANEL_MASK,
  maskComposite: "intersect",
  WebkitMaskComposite: "source-in",
} as const;

const HERO_IMAGE = {
  objectFit: "contain",
  filter: "drop-shadow(0 40px 60px rgba(0,0,0,0.55))",
} as const;

const PANEL_IMAGE = {
  objectFit: "cover",
  objectPosition: "62% 50%",
  opacity: 0.34,
} as const;

/* Kurung sudut yang mengapit lambang besar di beranda. */
const CORNERS = [
  "-top-2 -left-2 border-t border-l",
  "-top-2 -right-2 border-t border-r",
  "-bottom-2 -left-2 border-b border-l",
  "-right-2 -bottom-2 border-r border-b",
] as const;

/* `useLayoutEffect` hanya ada di peramban; di server ia jatuh ke `useEffect`
   supaya tidak memicu peringatan React saat render sisi server. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function sameRect(a: Rect, b: Rect) {
  return (
    Math.abs(a.x - b.x) < 2 &&
    Math.abs(a.y - b.y) < 2 &&
    Math.abs(a.width - b.width) < 2 &&
    Math.abs(a.height - b.height) < 2
  );
}

function measure(element: Element | null): Rect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

/** Jarak huruf dalam `em`, supaya ikut menyusut/membesar bersama ukurannya. */
function em(pixels: number, size: number) {
  if (!Number.isFinite(pixels) || !Number.isFinite(size) || size <= 0) {
    return "0em";
  }
  return `${pixels / size}em`;
}

/** Mengukur semua elemen bertanda `data-flight` di halaman yang sedang tampil. */
function captureSources(): Record<string, Source> {
  const sources: Record<string, Source> = {};

  document.querySelectorAll<HTMLElement>("[data-flight]").forEach((element) => {
    const name = element.dataset.flight;
    if (!name) return;

    const rect = measure(element);
    if (!rect) return;

    const source: Source = { rect };

    /* Metrik teks hanya relevan untuk elemen teks; `parseFloat` mengabaikan
       satuan piksel yang selalu dipakai `getComputedStyle`. */
    const style = getComputedStyle(element);
    const size = Number.parseFloat(style.fontSize);
    if (Number.isFinite(size)) {
      source.fontSize = size;
      const spacing = Number.parseFloat(style.letterSpacing);
      source.letterSpacing = Number.isFinite(spacing) ? spacing : 0;
    }
    source.color = style.color;

    /* Label "FiveM Kotakita" diawali garis emas tipis. Garis itu ikut terbang,
       jadi lebarnya perlu dicatat. Dikenali dari bentuknya — tipis dan kosong —
       bukan dari namanya. `offsetWidth` dipakai supaya garis yang sedang
       dianimasikan `scaleX` tetap terukur selebar aslinya. */
    const rule = element.firstElementChild as HTMLElement | null;
    if (rule && rule.offsetHeight <= 2 && rule.offsetWidth > 0) {
      source.ruleWidth = rule.offsetWidth;
      const gap = Number.parseFloat(style.columnGap);
      if (Number.isFinite(gap)) source.ruleGap = gap;
    }

    sources[name] = source;
  });

  return sources;
}

/** Sumber gambar yang benar-benar dipakai (next/image memakai URL optimizer). */
function imageSource(element: Element | null) {
  const image = element?.querySelector("img");
  if (!image) return undefined;
  return image.currentSrc || image.src || undefined;
}

export function BrandFlight() {
  const pathname = usePathname();
  const armed = useRef<{
    sources: Record<string, Source>;
    at: number;
    fromLanding: boolean;
  } | null>(null);
  const finished = useRef(0);
  const [legs, setLegs] = useState<Leg[]>([]);

  /* Lambang di lapisan melayang memakai `next/image` dengan URL optimizer yang
     sama seperti halaman, tetapi kalau belum pernah diambil ia bisa kosong
     pada frame pertama.

     Hanya dipanaskan di rute yang benar-benar memulai penerbangan. Sebelumnya
     ini berjalan di setiap halaman dan menunjuk berkas mentah, sehingga
     dasbor — yang tidak pernah menjalankan animasi — tetap mengunduh seluruh
     gambar lambang. */
  useEffect(() => {
    if (!BRAND_ROUTES.has(pathname)) return;

    const preload = new window.Image();
    preload.src = EMBLEM_SRC;
  }, [pathname]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;

      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return;

      /* Hanya antara rute yang punya identitas lengkap. */
      if (!BRAND_ROUTES.has(url.pathname)) return;
      if (!BRAND_ROUTES.has(window.location.pathname)) return;

      /* Di bawah `lg` panel kiri tidak ditampilkan, jadi lambang tujuan tidak
         punya tempat mendarat. Penerbangan dilewati sepenuhnya. */
      if (!window.matchMedia("(min-width: 1024px)").matches) return;

      armed.current = {
        sources: captureSources(),
        at: Date.now(),
        fromLanding: window.location.pathname === "/",
      };
    };

    document.addEventListener("click", handleClick, true);
    return () => document.removeEventListener("click", handleClick, true);
  }, []);

  /* Dijalankan sebelum peramban menggambar halaman baru, jadi elemen tujuan
     tidak pernah sempat terlihat di posisi akhirnya sebelum lapisan melayang
     mengambil alih. */
  useIsomorphicLayoutEffect(() => {
    const armedNow = armed.current;
    armed.current = null;
    if (!armedNow) return;

    /* Klik yang ternyata tidak jadi berpindah (misalnya ditahan penjaga rute)
       akan meninggalkan ukuran lama. Ukuran itu tidak boleh dipakai untuk
       navigasi berikutnya, karena titik asalnya sudah tidak berlaku. */
    if (Date.now() - armedNow.at > 3000) return;
    const sources = armedNow.sources;
    const fromLanding = armedNow.fromLanding;
    const toLanding = pathname === "/";

    /* Elemen identitas di halaman baru tidak perlu animasi masuk: kedatangannya
       sudah diperankan lapisan melayang. Tanda ini dipasang lebih dulu supaya
       pengukuran di bawah memakai kotak diam: `fade-up` menggeser judul 14px
       dan `anim-float` mengapungkan lambang naik-turun, jadi tanpa ini lapisan
       akan mendarat di tempat yang salah lalu tersentak ketika elemen aslinya
       muncul. */
    const present = Array.from(
      document.querySelectorAll<HTMLElement>("[data-flight]"),
    );
    present.forEach((element) => {
      element.dataset.flightSettled = "";
    });

    /* Bekukan dulu semua elemen identitas, baru ukur. `anim-float` mengapungkan
       lambang naik-turun, jadi tanpa ini kotak tujuan bisa tertangkap di tengah
       ayunan dan lapisan mendarat belasan piksel dari tempat aslinya. Daftarnya
       dipersempit lagi di bawah ke elemen yang benar-benar terbang — dan karena
       ini masih di dalam layout effect, keadaan sementara ini tidak pernah
       sempat tergambar. */
    const names = present
      .map((element) => element.dataset.flight)
      .filter((name): name is string => Boolean(name));
    if (names.length) {
      document.documentElement.dataset[HIDE_ATTRIBUTE] = names.join(" ");
    }

    const next: Leg[] = [];

    for (const [name, source] of Object.entries(sources)) {
      const element = document.querySelector(`[data-flight="${name}"]`);
      const to = measure(element);
      if (!to || sameRect(source.rect, to)) continue;

      const leg: Leg = {
        name: name as FlightName,
        from: source.rect,
        to,
        fromLanding,
        toLanding,
      };

      if (TEXT_NAMES.has(leg.name) && element) {
        const style = getComputedStyle(element);
        const size = Number.parseFloat(style.fontSize);
        const spacing = Number.parseFloat(style.letterSpacing);
        const ruleElement = element.firstElementChild as HTMLElement | null;
        const ruleWidth = ruleElement?.offsetWidth ?? 0;
        const ruleColor = ruleElement
          ? getComputedStyle(ruleElement).backgroundColor
          : "";
        const gap = Number.parseFloat(getComputedStyle(element).columnGap);

        leg.text = {
          value: (element.textContent ?? "").trim(),
          /* Ciri huruf diambil dari tujuan dan dipakai tetap sepanjang
             perjalanan; yang dianimasikan hanya ukuran, jarak huruf, dan
             kotaknya. */
          style: {
            fontFamily: style.fontFamily,
            fontWeight: style.fontWeight,
            fontStyle: style.fontStyle,
            textTransform: style.textTransform as CSSProperties["textTransform"],
          },
          fromSize: source.fontSize ?? size,
          /* Tinggi kotak satu baris teks sama dengan `line-height`-nya, jadi
             dipakai langsung: tidak perlu mengurai `line-height: normal`. */
          fromLeading: source.rect.height,
          toSize: size,
          toLeading: to.height,
          fromSpacing: em(source.letterSpacing ?? 0, source.fontSize ?? size),
          toSpacing: em(Number.isFinite(spacing) ? spacing : 0, size),
          fromColor: animatableColor(source.color ?? style.color),
          toColor: animatableColor(style.color),
          rule:
            source.ruleWidth !== undefined && ruleWidth > 0
              ? {
                  from: source.ruleWidth,
                  to: ruleWidth,
                  color: ruleColor,
                  fromGap: source.ruleGap ?? (Number.isFinite(gap) ? gap : 0),
                  toGap: Number.isFinite(gap) ? gap : 0,
                }
              : undefined,
        };
      }

      if (name === "kotakita") {
        leg.image = imageSource(element);
      }

      next.push(leg);
    }

    if (!next.length) {
      /* Tidak ada yang terbang (misalnya pindah antar halaman akses): biarkan
         animasi masuk halaman baru berjalan seperti biasa. */
      present.forEach((element) => {
        delete element.dataset.flightSettled;
      });
      delete document.documentElement.dataset[HIDE_ATTRIBUTE];
      return;
    }

    /* Sembunyikan hanya yang benar-benar terbang. Elemen yang kebetulan sudah
       berada di tempatnya tidak boleh ikut disembunyikan — ia tidak punya
       lapisan pengganti, jadi akan berkedip hilang lalu muncul lagi. */
    document.documentElement.dataset[HIDE_ATTRIBUTE] = next
      .map((leg) => leg.name)
      .join(" ");

    finished.current = 0;
    setLegs(next);
  }, [pathname]);

  /* Kalau komponen dilepas saat identitas masih melayang, elemen aslinya
     jangan sampai tertinggal tersembunyi. */
  useEffect(() => {
    return () => {
      delete document.documentElement.dataset[HIDE_ATTRIBUTE];
    };
  }, []);

  /* Atribut sembunyi dilepas setelah lapisan melayang benar-benar hilang dari
     DOM. Kalau dilepas lebih dulu, ada satu frame dengan elemen asli dan
     lapisan salinan tampil bersamaan. */
  const flying = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (legs.length > 0) {
      flying.current = true;
      return;
    }
    if (!flying.current) return;
    flying.current = false;
    delete document.documentElement.dataset[HIDE_ATTRIBUTE];
  }, [legs.length]);

  const handleDone = () => {
    finished.current += 1;
    if (finished.current < legs.length) return;
    setLegs([]);
  };

  if (!legs.length) return null;

  return (
    <>
      {legs.map((leg) => {
        if (leg.name === "brandmark") {
          return <LockupLeg key={leg.name} leg={leg} onDone={handleDone} />;
        }
        if (leg.text) {
          return <TextLeg key={leg.name} leg={leg} onDone={handleDone} />;
        }
        if (leg.image) {
          return <ImageLeg key={leg.name} leg={leg} onDone={handleDone} />;
        }
        return <EmblemLeg key={leg.name} leg={leg} onDone={handleDone} />;
      })}
    </>
  );
}

/* ---------------------------------------------------------------- lambang */

function EmblemLeg({ leg, onDone }: { leg: Leg; onDone: () => void }) {
  const fromLanding = leg.fromLanding ?? false;
  const toLanding = leg.toLanding ?? false;

  /* Dua wajah: beranda (gambar utuh + kurung sudut) dan panel (terpotong,
     diredupkan, ber-mask). Tiap wajah hanya berubah bila ujungnya memang
     berbeda — jadi penerbangan beranda→akses menyilangkan keduanya, sedangkan
     akses→akses cukup menggeser ukurannya tanpa ada yang memudar. */
  return (
    <motion.div
      aria-hidden
      data-flight-clone={leg.name}
      initial={{ x: leg.from.x, y: leg.from.y, width: leg.from.width, height: leg.from.height }}
      animate={{ x: leg.to.x, y: leg.to.y, width: leg.to.width, height: leg.to.height }}
      transition={{ duration: DURATION, ease: EMBLEM_EASE }}
      onAnimationComplete={onDone}
      className="pointer-events-none fixed top-0 left-0 z-0"
    >
      <motion.div
        initial={{ opacity: fromLanding ? 1 : 0 }}
        animate={{ opacity: toLanding ? 1 : 0 }}
        transition={{ duration: FACE_FADE, ease: "easeInOut" }}
        className="absolute inset-0"
      >
        <Image
          src={EMBLEM_SRC}
          alt=""
          fill
          sizes="100vw"
          unoptimized
          style={HERO_IMAGE}
        />
        {CORNERS.map((corner) => (
          <span
            key={corner}
            className={`pointer-events-none absolute size-6 border-gold/45 ${corner}`}
          />
        ))}
      </motion.div>

      <motion.div
        initial={{ opacity: fromLanding ? 0 : 1 }}
        animate={{ opacity: toLanding ? 0 : 1 }}
        transition={{ duration: FACE_FADE, ease: "easeInOut" }}
        className="absolute inset-0 overflow-hidden"
        style={PANEL_MASK_STYLE}
      >
        <Image
          src={EMBLEM_SRC}
          alt=""
          fill
          sizes="100vw"
          unoptimized
          style={PANEL_IMAGE}
        />
      </motion.div>
    </motion.div>
  );
}

/* ------------------------------------------------------------ identitas */

function LockupLeg({ leg, onDone }: { leg: Leg; onDone: () => void }) {
  /* Bentuknya sama di kedua halaman (itu inti perubahannya), jadi lapisan ini
     cukup menggeser — tidak ada yang membesar atau memudar. */
  return (
    <motion.div
      aria-hidden
      data-flight-clone={leg.name}
      initial={{ x: leg.from.x, y: leg.from.y }}
      animate={{ x: leg.to.x, y: leg.to.y }}
      transition={{ duration: DURATION, ease: EASE }}
      onAnimationComplete={onDone}
      className="pointer-events-none fixed top-0 left-0 z-[60]"
    >
      <BrandLockup priority />
    </motion.div>
  );
}

/* ------------------------------------------------------------- teks judul */

function TextLeg({ leg, onDone }: { leg: Leg; onDone: () => void }) {
  const text = leg.text;
  if (!text) return null;

  /* Ukuran huruf dianimasikan langsung, bukan diskalakan dengan transform:
     huruf jadi tetap tajam sepanjang perjalanan, dan lebar barisnya mengikuti
     sendiri karena elemen ini selebar isinya. */
  return (
    <motion.div
      aria-hidden
      data-flight-clone={leg.name}
      initial={{
        x: leg.from.x,
        y: leg.from.y,
        fontSize: `${text.fromSize}px`,
        lineHeight: `${text.fromLeading}px`,
        letterSpacing: text.fromSpacing,
        columnGap: text.rule ? `${text.rule.fromGap}px` : undefined,
        color: text.fromColor,
      }}
      animate={{
        x: leg.to.x,
        y: leg.to.y,
        fontSize: `${text.toSize}px`,
        lineHeight: `${text.toLeading}px`,
        letterSpacing: text.toSpacing,
        columnGap: text.rule ? `${text.rule.toGap}px` : undefined,
        color: text.toColor,
      }}
      transition={{ duration: DURATION, ease: EASE }}
      onAnimationComplete={onDone}
      className="pointer-events-none fixed top-0 left-0 z-[60] flex items-center whitespace-nowrap"
      style={text.style}
    >
      {text.rule ? (
        <motion.span
          aria-hidden
          className="block h-px shrink-0"
          style={{ backgroundColor: text.rule.color }}
          initial={{ width: text.rule.from }}
          animate={{ width: text.rule.to }}
          transition={{ duration: DURATION, ease: EASE }}
        />
      ) : null}
      {text.value}
    </motion.div>
  );
}

/* ------------------------------------------------------------ logo server */

function ImageLeg({ leg, onDone }: { leg: Leg; onDone: () => void }) {
  return (
    <motion.div
      aria-hidden
      data-flight-clone={leg.name}
      initial={{ x: leg.from.x, y: leg.from.y, width: leg.from.width, height: leg.from.height }}
      animate={{ x: leg.to.x, y: leg.to.y, width: leg.to.width, height: leg.to.height }}
      transition={{ duration: DURATION, ease: EASE }}
      onAnimationComplete={onDone}
      className="pointer-events-none fixed top-0 left-0 z-[60]"
    >
      <Image
        src={leg.image ?? ""}
        alt=""
        fill
        unoptimized
        sizes="100vw"
        style={{ objectFit: "contain" }}
      />
    </motion.div>
  );
}
