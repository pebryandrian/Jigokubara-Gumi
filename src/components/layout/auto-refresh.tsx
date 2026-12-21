"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** Seberapa sering halaman disegarkan saat tab terbuka dan terlihat. */
const REFRESH_INTERVAL_MS = 30_000;
/** Saat tab kembali aktif, segarkan hanya bila data lebih tua dari ini. */
const STALE_AFTER_MS = 10_000;

/** True bila pengguna sedang mengisi form atau membuka dialog/popover. */
function isBusy() {
  if (typeof document === "undefined") return true;

  if (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="listbox"], [data-slot="popover-content"], [data-slot="sheet-content"]'
    )
  ) {
    return true;
  }

  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;

  const tag = active.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  if (active.isContentEditable) return true;
  if (active.closest('[contenteditable="true"]')) return true;

  return false;
}

/**
 * Menyegarkan data halaman secara berkala tanpa reload penuh, sehingga
 * antrean persetujuan, angka badge, dan riwayat tidak perlu di-refresh manual.
 * Berhenti saat tab tidak terlihat atau pengguna sedang mengisi form/membuka
 * dialog agar ketikan dan pilihan tidak terganggu.
 */
export function AutoRefresh() {
  const router = useRouter();
  const lastRefresh = useRef(0);

  useEffect(() => {
    lastRefresh.current = Date.now();

    function refreshIfPossible(force = false) {
      if (document.visibilityState !== "visible") return;
      if (isBusy()) return;
      if (!force && Date.now() - lastRefresh.current < STALE_AFTER_MS) {
        return;
      }
      lastRefresh.current = Date.now();
      router.refresh();
    }

    const interval = window.setInterval(() => refreshIfPossible(), REFRESH_INTERVAL_MS);

    function handleVisibility() {
      if (document.visibilityState === "visible") refreshIfPossible();
    }
    function handleFocus() {
      refreshIfPossible();
    }

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [router]);

  return null;
}
