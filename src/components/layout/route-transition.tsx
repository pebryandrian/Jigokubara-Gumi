"use client";

import { AnimatePresence, motion, type Variants } from "motion/react";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Perpindahan halaman ala korsel: halaman lama terdorong keluar ke kiri,
 * halaman baru masuk dari kanan. Saat kembali ke beranda arahnya dibalik.
 *
 * Arah ditetapkan ketika tautan diklik, bukan saat halaman baru dirender,
 * supaya animasi keluar sudah tahu harus ke mana sejak frame pertama.
 *
 * Hanya halaman publik (beranda + rute akses) yang dibungkus. Dasbor punya
 * tata letaknya sendiri — bilah sisi `fixed` dan header `sticky` — dan
 * pembungkus ber-transform akan mengubah acuan elemen-elemen itu.
 */

/** Rute yang ikut animasi geser. Dasbor sengaja tidak termasuk. */
const ANIMATED_ROUTES = new Set([
  "/",
  "/login",
  "/register",
  "/pending",
  "/lupa-sandi",
  "/atur-ulang-sandi",
  "/auth-error",
]);

type Direction = 1 | -1;

let direction: Direction = 1;

const EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];
const DURATION = 0.55;

const slide: Variants = {
  enter: (dir: Direction) => ({ x: dir > 0 ? "100%" : "-100%" }),
  center: { x: "0%" },
  exit: (dir: Direction) => ({ x: dir > 0 ? "-100%" : "100%" }),
};

export function RouteTransition({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();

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

      direction = url.pathname === "/" ? -1 : 1;
    };

    const handlePopState = () => {
      direction = -1;
    };

    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  if (!ANIMATED_ROUTES.has(pathname)) {
    return <>{children}</>;
  }

  return (
    /* Lama dan baru menempati sel grid yang sama, jadi keduanya bisa bergeser
       bersamaan tanpa saling menumpuk. `overflow-x-clip` menahan halaman yang
       masih di luar layar agar tidak memunculkan bilah geser mendatar —
       `clip`, bukan `hidden`, supaya tidak membuat wadah gulir baru. */
    <div className="relative grid w-full flex-1 overflow-x-clip">
      <AnimatePresence initial={false} custom={direction}>
        <motion.div
          key={pathname}
          custom={direction}
          variants={slide}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: DURATION, ease: EASE }}
          className="col-start-1 row-start-1 w-full"
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
