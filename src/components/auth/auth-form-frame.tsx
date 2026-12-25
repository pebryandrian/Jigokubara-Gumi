"use client";

import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";

/* Hanya halaman pendaftaran yang kartunya lebih lebar: di sana ada baris dua
   kolom (Nama IC + Username) yang butuh ruang lebih. Halaman akses lain tetap
   memakai lebar kartu semula. */
const EXPANDED_PATH = "/register";
const MAX_WIDTH = { regular: "28rem", expanded: "36rem" } as const;

/* Samakan dengan transisi perbesar/perkecil kartu. */
const RESIZE_MS = 520;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

type Box = {
  width: number;
  height: number;
  cardHeight: number;
};

function measure(frame: HTMLDivElement): Box {
  const card = frame.querySelector<HTMLElement>('[data-slot="card"]');
  return {
    width: frame.offsetWidth,
    height: frame.offsetHeight,
    cardHeight: card ? card.offsetHeight : 0,
  };
}

/**
 * Bingkai kolom form halaman akses.
 *
 * Saat berpindah antara halaman masuk dan halaman pendaftaran, kolom form
 * membesar (atau mengecil) dengan mulus alih-alih bertukar ukuran sekaligus.
 * Layout halaman akses tetap terpasang selama berpindah rute, jadi bingkai ini
 * tidak ikut dilepas dan bisa menganimasikan perubahan ukurannya:
 *
 * - lebar dan tinggi bingkai ditransisikan lewat CSS (`max-width`, `height`);
 * - tinggi kartu di dalamnya dianimasikan terpisah dengan Web Animations API,
 *   sebab kartu adalah elemen dengan `height: auto` yang tidak bisa
 *   ditransisikan CSS. Keduanya memakai durasi dan kurva yang sama sehingga
 *   kotak kartu tumbuh dari kotak lama ke kotak baru tanpa hentakan;
 * - kartu memang sudah `overflow-hidden`, jadi isi yang belum muat terpotong
 *   rapi selama proses membesar.
 *
 * Saat diam (bukan sedang berpindah rute) ukuran dicatat ulang lewat
 * `ResizeObserver`, supaya perubahan jendela tidak membuat animasi berikutnya
 * berangkat dari ukuran lama.
 */
export function AuthFormFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const expanded = pathname === EXPANDED_PATH;

  const frameRef = useRef<HTMLDivElement>(null);
  const previous = useRef<Box | null>(null);
  const shownPath = useRef(pathname);
  const cardAnimation = useRef<Animation | null>(null);
  const cardSpan = useRef<{ from: number; to: number } | null>(null);
  const timeout = useRef<number | null>(null);
  const animating = useRef(false);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const changed = shownPath.current !== pathname;
    shownPath.current = pathname;

    /* Kalau animasi sebelumnya belum selesai (klik sangat cepat),
       berangkatlah dari ukuran yang benar-benar sedang tampil. Kartu adalah
       elemen baru setelah rute berganti, jadi tinggi kartu yang sedang tampil
       dihitung dari progres animasi lama, bukan dari kartu baru. */
    let from = previous.current;
    if (animating.current) {
      const live = measure(frame);
      const span = cardSpan.current;
      const progress = cardAnimation.current?.effect?.getComputedTiming().progress;
      const liveCardHeight =
        span && typeof progress === "number"
          ? span.from + (span.to - span.from) * progress
          : live.cardHeight;
      from = { ...live, cardHeight: liveCardHeight };
    }

    if (timeout.current !== null) {
      window.clearTimeout(timeout.current);
      timeout.current = null;
    }
    cardAnimation.current?.cancel();
    cardAnimation.current = null;
    cardSpan.current = null;
    animating.current = false;

    /* Ukur dulu ukuran akhir pada lebar tujuan, tanpa transisi. */
    frame.style.transition = "none";
    frame.style.height = "auto";
    frame.style.maxWidth = expanded ? MAX_WIDTH.expanded : MAX_WIDTH.regular;
    const card = frame.querySelector<HTMLElement>('[data-slot="card"]');
    if (card) card.style.height = "";

    const to = measure(frame);

    if (!changed || !from) {
      previous.current = to;
      return;
    }

    /* Kembalikan ke ukuran lama, paksa peramban mencatatnya, lalu lepas
       transisi ke ukuran akhir. */
    frame.style.maxWidth = `${from.width}px`;
    frame.style.height = `${from.height}px`;
    void frame.offsetHeight;

    animating.current = true;
    frame.style.transition = `max-width ${RESIZE_MS}ms ${EASE}, height ${RESIZE_MS}ms ${EASE}`;
    frame.style.maxWidth = `${to.width}px`;
    frame.style.height = `${to.height}px`;

    if (
      card &&
      from.cardHeight > 0 &&
      to.cardHeight > 0 &&
      Math.abs(from.cardHeight - to.cardHeight) > 1
    ) {
      cardSpan.current = { from: from.cardHeight, to: to.cardHeight };
      cardAnimation.current = card.animate(
        [
          { height: `${from.cardHeight}px` },
          { height: `${to.cardHeight}px` },
        ],
        { duration: RESIZE_MS, easing: EASE, fill: "both" }
      );
    }

    previous.current = to;

    timeout.current = window.setTimeout(() => {
      timeout.current = null;
      cardAnimation.current?.cancel();
      cardAnimation.current = null;
      cardSpan.current = null;
      frame.style.transition = "none";
      frame.style.maxWidth = expanded ? MAX_WIDTH.expanded : MAX_WIDTH.regular;
      frame.style.height = "";
      if (card) card.style.height = "";
      animating.current = false;
      previous.current = measure(frame);
    }, RESIZE_MS + 60);
  }, [expanded, pathname]);

  /* Jaga catatan ukuran tetap benar saat jendela diubah ukurannya atau
     perangkat diputar, selama tidak ada animasi yang sedang berjalan. */
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const observer = new ResizeObserver(() => {
      if (animating.current) return;
      previous.current = measure(frame);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (timeout.current !== null) window.clearTimeout(timeout.current);
      cardAnimation.current?.cancel();
    };
  }, []);

  return (
    <div
      ref={frameRef}
      className="auth-frame w-full"
      style={{ maxWidth: expanded ? MAX_WIDTH.expanded : MAX_WIDTH.regular }}
    >
      {children}
    </div>
  );
}
