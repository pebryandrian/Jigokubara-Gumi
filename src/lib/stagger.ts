import type { CSSProperties } from "react";

/**
 * Jeda antar item saat daftar muncul bergiliran (milidetik). Cukup pendek
 * supaya item terakhir tidak terasa menunggu, tetapi masih terlihat satu
 * per satu.
 */
export const STAGGER_STEP_MS = 30;

/**
 * Item setelah indeks ini muncul bersamaan. Tanpa batas, daftar panjang
 * (mis. 24 kartu di Brankas) akan membuat item paling bawah menunggu lama
 * dan halaman terasa lemot.
 */
export const STAGGER_MAX_INDEX = 10;

/**
 * Gaya untuk item ke-`index` agar ikut animasi `.stagger-item`
 * (lihat `globals.css`). Murni fungsi biasa sehingga aman dipanggil dari
 * Server Component maupun Client Component.
 */
export function staggerStyle(index: number): CSSProperties {
  const safe = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return {
    "--stagger-delay": `${Math.min(safe, STAGGER_MAX_INDEX) * STAGGER_STEP_MS}ms`,
  } as CSSProperties;
}
