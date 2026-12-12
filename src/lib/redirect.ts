/**
 * Memvalidasi tujuan pengalihan setelah masuk.
 *
 * Parameter `next` diisi oleh proxy saat pengguna membuka halaman internal
 * tanpa sesi, lalu dipakai halaman masuk untuk mengembalikan mereka ke
 * halaman yang dituju. Nilainya datang dari URL, jadi harus diperiksa:
 * hanya path internal yang diterima, agar tautan seperti
 * `/login?next=//situs-lain` tidak bisa dipakai mengalihkan pengguna ke
 * domain lain (open redirect).
 */
export function safeNextPath(
  value: string | null | undefined,
  fallback: string | null = null
): string | null {
  if (!value) return fallback;

  const trimmed = value.trim();

  // Wajib path absolut internal.
  if (!trimmed.startsWith("/")) return fallback;
  // Peramban membaca "//host" dan "/\host" sebagai alamat luar.
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  // Karakter kontrol bisa menyamarkan tujuan sebenarnya.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return fallback;

  return trimmed;
}
