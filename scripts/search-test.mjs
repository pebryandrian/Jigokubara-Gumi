// Uji bantuan pencarian global (src/lib/search.ts) tanpa jaringan.
import assert from "node:assert/strict";
import {
  GLOBAL_SEARCH_MAX_QUERY,
  GLOBAL_SEARCH_MIN_QUERY,
  isSearchableQuery,
  normalizeSearchQuery,
  searchHref,
} from "../src/lib/search.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

check("normalizeSearchQuery merapikan spasi dan karakter berbahaya", () => {
  assert.equal(normalizeSearchQuery("  peluru   9mm  "), "peluru 9mm");
  assert.equal(normalizeSearchQuery("a,b(c)%d_e\"f'g"), "a b c d e f g");
  assert.equal(normalizeSearchQuery("nama\u0000baru"), "nama baru");
  assert.equal(normalizeSearchQuery(""), "");
});

check("normalizeSearchQuery menolak nilai bukan string dan membatasi panjang", () => {
  assert.equal(normalizeSearchQuery(null), "");
  assert.equal(normalizeSearchQuery(undefined), "");
  assert.equal(normalizeSearchQuery(123), "");
  assert.equal(normalizeSearchQuery("x".repeat(200)).length, GLOBAL_SEARCH_MAX_QUERY);
});

check("isSearchableQuery minimal dua karakter", () => {
  assert.equal(GLOBAL_SEARCH_MIN_QUERY, 2);
  assert.equal(isSearchableQuery(""), false);
  assert.equal(isSearchableQuery("a"), false);
  assert.equal(isSearchableQuery("ab"), true);
});

check("searchHref meng-encode kata kunci dan tanpa q bila kosong", () => {
  assert.equal(searchHref("/brankas", "Peluru 9mm"), "/brankas?q=Peluru%209mm");
  assert.equal(searchHref("/announcements", "  "), "/announcements");
  assert.equal(searchHref("/archives", "a&b=c"), "/archives?q=a%26b%3Dc");
});

console.log(`\nPENCARIAN LULUS — ${checks} pemeriksaan`);
