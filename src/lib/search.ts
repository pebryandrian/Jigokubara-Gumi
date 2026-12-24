/**
 * Bantuan pencarian global. Modul murni (tanpa Next.js/Supabase) agar bisa
 * diuji langsung lewat `scripts/search-test.mjs`.
 */

export const GLOBAL_SEARCH_MIN_QUERY = 2;
export const GLOBAL_SEARCH_MAX_QUERY = 60;

/**
 * Membersihkan kata kunci dari karakter yang bisa merusak filter PostgREST
 * (`or`, `ilike`) atau menyisipkan wildcard tak terduga. Spasi dirapikan dan
 * panjang dibatasi.
 */
export function normalizeSearchQuery(value: unknown): string {
  if (typeof value !== "string") return "";

  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[%_,()"'`\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, GLOBAL_SEARCH_MAX_QUERY)
    .trim();
}

export function isSearchableQuery(term: string): boolean {
  return term.length >= GLOBAL_SEARCH_MIN_QUERY;
}

/** Tautan halaman dengan filter `q` yang sudah di-encode. */
export function searchHref(basePath: string, term: string): string {
  const clean = normalizeSearchQuery(term);
  return clean ? `${basePath}?q=${encodeURIComponent(clean)}` : basePath;
}
