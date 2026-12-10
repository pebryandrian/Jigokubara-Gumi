"use client";

import { useEffect, useRef, useState } from "react";

interface CountUpProps {
  value: number;
  prefix?: string;
  suffix?: string;
  minDigits?: number;
  duration?: number;
  className?: string;
}

/**
 * Angka yang menghitung naik saat elemen masuk viewport.
 *
 * Nilai akhir dirender sejak awal agar tetap benar tanpa JavaScript. Animasi
 * hanya dijalankan untuk elemen yang belum terlihat saat halaman dimuat,
 * sehingga angka di layar pertama tidak berkedip dari nol.
 */
export function CountUp({
  value,
  prefix = "",
  suffix = "",
  minDigits = 2,
  duration = 1600,
  className,
}: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    // Elemen yang sudah terlihat saat mount tidak dianimasikan.
    if (node.getBoundingClientRect().top < window.innerHeight * 0.92) {
      return;
    }

    let frame = 0;
    let startTime: number | null = null;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();

        const tick = (time: number) => {
          if (startTime === null) startTime = time;
          const progress = Math.min((time - startTime) / duration, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          setDisplay(Math.round(eased * value));
          if (progress < 1) frame = requestAnimationFrame(tick);
        };

        setDisplay(0);
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.4 }
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, duration]);

  return (
    <span ref={ref} className={className}>
      {prefix}
      {String(display).padStart(minDigits, "0")}
      {suffix}
    </span>
  );
}
