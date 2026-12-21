"use client";

import { useEffect } from "react";

/**
 * Mendaftarkan service worker agar aplikasi bisa dipasang ke layar utama
 * (PWA). Hanya berjalan di browser yang mendukung dan di luar mode dev.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Gagal mendaftar tidak mengganggu aplikasi; cukup tanpa mode pasang.
      });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }
  }, []);

  return null;
}
