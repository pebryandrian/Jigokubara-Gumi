/**
 * Rute yang punya identitas lengkap untuk animasi terbang antarhalaman.
 *
 * Dipisah dari `brand-flight-impl.tsx` agar pembungkus ringan dapat
 * memutuskan apakah animasi (dan pustaka `motion`) perlu dimuat sama sekali.
 * Rute lain — dasbor, misalnya — tidak pernah memuatnya.
 */
export const BRAND_ROUTES = new Set([
  "/",
  "/login",
  "/register",
  "/pending",
  "/lupa-sandi",
  "/atur-ulang-sandi",
  "/auth-error",
]);
