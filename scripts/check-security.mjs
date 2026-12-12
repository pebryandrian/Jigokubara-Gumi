import fs from "node:fs";
import path from "node:path";

const env = {};
for (const line of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const i = t.indexOf("=");
  if (i < 0) continue;
  env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
}

const url = env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const secret = env.SUPABASE_SERVICE_ROLE_KEY;

let failures = 0;
const results = [];

function report(label, ok, detail = "") {
  results.push(`${ok ? "LULUS" : "GAGAL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

const admin = {
  apikey: secret,
  Authorization: `Bearer ${secret}`,
  Accept: "application/json",
  "Content-Type": "application/json",
  "User-Agent": "jigokubara-sec-check/1.0",
};

async function login(email, password) {
  const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`login ${email} gagal: ${response.status}`);
  return response.json();
}

function sessionHeaders(token) {
  return {
    apikey: anon,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
    "User-Agent": "jigokubara-sec-check/1.0",
  };
}

async function request(pathname, { token, method = "GET", body } = {}) {
  const response = await fetch(`${url}${pathname}`, {
    method,
    headers: sessionHeaders(token),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, ok: response.ok, data, text };
}

const oyabun = await login("oyabun.test@jigokubara.test", "Jigokubara#2026!Test");
const aniki = await login("pending.test@jigokubara.test", "Pending#2026!Test");
const waka = await login("waka.test@jigokubara.test", "Waka#2026!Test");

const rejectedProfile = await fetch(
  `${url}/rest/v1/profiles?select=id&status=eq.rejected&limit=1`,
  { headers: admin }
).then((r) => r.json());
const anikiRank = await fetch(`${url}/rest/v1/ranks?select=id&name=eq.Aniki`, {
  headers: admin,
}).then((r) => r.json());

// 1. Aniki tidak boleh approve
{
  const r = await request("/rest/v1/rpc/approve_member", {
    token: aniki.access_token,
    method: "POST",
    body: { p_user_id: rejectedProfile[0].id, p_rank_id: anikiRank[0].id },
  });
  report(
    "Aniki ditolak RPC approve_member",
    !r.ok && /oyabun/i.test(r.text),
    `HTTP ${r.status}`
  );
}

// 2. Aniki tidak boleh ubah status sendiri
{
  const r = await request(`/rest/v1/profiles?id=eq.${aniki.user.id}`, {
    token: aniki.access_token,
    method: "PATCH",
    body: { status: "suspended" },
  });
  report("Anggota tidak bisa ubah status sendiri", !r.ok, `HTTP ${r.status}`);
}

// 3. Aniki tidak boleh menaikkan dirinya ke Oyabun
{
  const oyabunRank = await fetch(`${url}/rest/v1/ranks?select=id&name=eq.Oyabun`, {
    headers: admin,
  }).then((r) => r.json());
  const r = await request(`/rest/v1/profiles?id=eq.${aniki.user.id}`, {
    token: aniki.access_token,
    method: "PATCH",
    body: { rank_id: oyabunRank[0].id },
  });
  const after = await fetch(
    `${url}/rest/v1/profiles?select=rank_id&id=eq.${aniki.user.id}`,
    { headers: admin }
  ).then((res) => res.json());
  report(
    "Anggota tidak bisa menaikkan jabatan sendiri ke Oyabun",
    !r.ok || after[0]?.rank_id !== oyabunRank[0].id,
    `HTTP ${r.status}`
  );
}

// 4. Anggota tidak bisa update audit log
{
  const r = await request("/rest/v1/activity_logs?id=neq.00000000-0000-0000-0000-000000000000", {
    token: aniki.access_token,
    method: "PATCH",
    body: { action: "tampered" },
  });
  report("Anggota tidak bisa UPDATE activity_logs", !r.ok, `HTTP ${r.status}`);
}

// 5. Oyabun juga tidak bisa update audit log
{
  const r = await request("/rest/v1/activity_logs?id=neq.00000000-0000-0000-0000-000000000000", {
    token: oyabun.access_token,
    method: "PATCH",
    body: { action: "tampered" },
  });
  report("Oyabun tidak bisa UPDATE activity_logs", !r.ok, `HTTP ${r.status}`);
}

// 6. Tidak bisa delete audit log
{
  const r = await request("/rest/v1/activity_logs?id=neq.00000000-0000-0000-0000-000000000000", {
    token: aniki.access_token,
    method: "DELETE",
  });
  report("activity_logs tidak bisa dihapus", !r.ok, `HTTP ${r.status}`);
}

// 7. Anggota hanya baca profil sendiri
{
  const r = await request("/rest/v1/profiles?select=id,username", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota hanya membaca profil sendiri via tabel",
    r.ok && rows.length === 1 && rows[0].id === aniki.user.id,
    `baris=${rows.length}`
  );
}

// 8. Direktori aktif non-sensitif
{
  const r = await request(
    "/rest/v1/active_member_directory?select=ic_name,username,rank_name",
    { token: aniki.access_token }
  );
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota membaca direktori aktif non-sensitif",
    r.ok && rows.length >= 2 && !("rejection_reason" in (rows[0] ?? {})),
    `${rows.length} anggota aktif`
  );
}

// 9. Aniki tidak bisa baca audit log (tanpa audit.read)
{
  const r = await request("/rest/v1/activity_logs?select=id&limit=5", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report("Aniki tanpa audit.read melihat 0 log", r.ok && rows.length === 0, `baris=${rows.length}`);
}

// 10. Aniki tidak bisa ubah settings
{
  const r = await request("/rest/v1/organization_settings?key=eq.org_name", {
    token: aniki.access_token,
    method: "PATCH",
    body: { value: "Diubah Aniki" },
  });
  const changed = await fetch(
    `${url}/rest/v1/organization_settings?select=value&key=eq.org_name`,
    { headers: admin }
  ).then((res) => res.json());
  report(
    "Aniki tidak bisa mengubah organization_settings",
    !r.ok || changed[0]?.value !== "Diubah Aniki",
    `HTTP ${r.status}`
  );
}

// 11. Oyabun bisa baca semua profil
{
  const r = await request("/rest/v1/profiles?select=id,status", {
    token: oyabun.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report("Oyabun membaca semua profil", r.ok && rows.length >= 3, `baris=${rows.length}`);
}

// ------------------------------------------------------------
// Fase 2 — Brankas
// ------------------------------------------------------------
const firstItem = await fetch(`${url}/rest/v1/items?select=id,category_id&limit=1`, {
  headers: admin,
}).then((res) => res.json());

// 12. Aniki membaca katalog
{
  const r = await request("/rest/v1/items?select=id,name&limit=100", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report("Aniki membaca katalog brankas", r.ok && rows.length === 65, `baris=${rows.length}`);
}

// 13. Aniki tidak bisa restock
{
  const r = await request("/rest/v1/rpc/record_stock_movement", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_item_id: firstItem[0]?.id,
      p_type: "restock",
      p_quantity: 5,
      p_note: "Coba oleh Aniki",
      p_reference_id: null,
    },
  });
  report("Aniki ditolak RPC record_stock_movement", !r.ok, `HTTP ${r.status}`);
}

// 14. Aniki tidak bisa mengubah kategori
{
  const r = await request("/rest/v1/rpc/save_category", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_id: null,
      p_name: "Kategori Liar",
      p_description: null,
      p_sort_order: 99,
      p_is_active: true,
    },
  });
  report("Aniki ditolak RPC save_category", !r.ok, `HTTP ${r.status}`);
}

// 15. Aniki tidak bisa INSERT items langsung
{
  const r = await request("/rest/v1/items", {
    token: aniki.access_token,
    method: "POST",
    body: {
      category_id: firstItem[0]?.category_id,
      name: "Barang Liar",
    },
  });
  report("Aniki ditolak INSERT items langsung", !r.ok, `HTTP ${r.status}`);
}

// 16. Riwayat stok tidak bisa diubah walau oleh Oyabun
{
  const r = await request(
    "/rest/v1/stock_movements?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "PATCH",
      body: { quantity: 1 },
    }
  );
  report("Oyabun tidak bisa UPDATE stock_movements", !r.ok, `HTTP ${r.status}`);
}

// 17. Riwayat stok tidak bisa dihapus
{
  const r = await request(
    "/rest/v1/stock_movements?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "DELETE",
    }
  );
  report("stock_movements tidak bisa dihapus", !r.ok, `HTTP ${r.status}`);
}

// 18. Pengguna ditolak tidak melihat katalog
{
  const rejected = await login("aniki.test@jigokubara.test", "Aniki#2026!Test");
  const r = await request("/rest/v1/items?select=id&limit=5", {
    token: rejected.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report("Pengguna ditolak melihat 0 barang", r.ok && rows.length === 0, `baris=${rows.length}`);
}

// 19. View stok tersedia untuk anggota
{
  const r = await request("/rest/v1/item_stock?select=id,stock_status&limit=100", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota membaca view item_stock",
    r.ok && rows.length === 65,
    `baris=${rows.length}`
  );
}

// ------------------------------------------------------------
// Fase 3 — Order
// ------------------------------------------------------------
// 20. Aniki tidak bisa membuat order lewat tabel langsung
{
  const r = await request("/rest/v1/orders", {
    token: aniki.access_token,
    method: "POST",
    body: { user_id: aniki.user.id, status: "menunggu" },
  });
  report("Aniki ditolak INSERT orders langsung", !r.ok, `HTTP ${r.status}`);
}

// 21. Aniki tidak bisa ACC order
{
  const r = await request("/rest/v1/rpc/decide_order", {
    token: aniki.access_token,
    method: "POST",
    body: { p_order_id: "00000000-0000-0000-0000-000000000000", p_approve: true, p_reason: null },
  });
  report("Aniki ditolak RPC decide_order", !r.ok, `HTTP ${r.status}`);
}

// 22. Aniki hanya melihat order miliknya
{
  const r = await request("/rest/v1/orders?select=id,user_id", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota hanya melihat order sendiri",
    r.ok && rows.every((row) => row.user_id === aniki.user.id),
    `baris=${rows.length}`
  );
}

// 23. Waka melihat seluruh order
{
  const r = await request("/rest/v1/orders?select=id", {
    token: waka.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report("Waka membaca seluruh order", r.ok, `baris=${rows.length}`);
}

// 24. Order tidak bisa diubah langsung
{
  const r = await request(
    "/rest/v1/orders?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: waka.access_token,
      method: "PATCH",
      body: { status: "selesai" },
    }
  );
  report("Order tidak bisa diubah lewat tabel", !r.ok, `HTTP ${r.status}`);
}

// 24a. Barang setoran tidak bisa diambil lewat order
const catalogResponse = await fetch(
  `${url}/rest/v1/items?select=id,name,is_sellable`,
  { headers: admin }
).then((res) => res.json()).catch(() => []);
const catalogRows = Array.isArray(catalogResponse) ? catalogResponse : [];
const setoranItem = catalogRows.find((row) => row.name === "Berlian");
const jualanItem = catalogRows.find((row) => row.name === "EXTENDED PISTOL");

{
  const r = await request("/rest/v1/rpc/create_order", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_items: [{ item_id: setoranItem?.id, quantity: 1 }],
      p_note: null,
    },
  });
  report("Barang setoran ditolak diambil lewat order", !r.ok, `HTTP ${r.status}`);
}

// 24b. Barang jualan tidak bisa disetor
{
  const r = await request("/rest/v1/rpc/submit_deposit", {
    token: aniki.access_token,
    method: "POST",
    body: { p_item_id: jualanItem?.id, p_quantity: 1, p_note: null },
  });
  report("Barang jualan ditolak disetor", !r.ok, `HTTP ${r.status}`);
}

// ------------------------------------------------------------
// Fase 4 — Treasury
// ------------------------------------------------------------
const accounts = await fetch(
  `${url}/rest/v1/treasury_accounts?select=id,code`,
  { headers: admin }
).then((res) => res.json());
const putih = accounts.find((row) => row.code === "putih");

// 25. Dua akun saldo tersedia
{
  report(
    "Dua akun saldo tersedia",
    Array.isArray(accounts) && accounts.length === 2,
    accounts.map((row) => row.code).join(", ")
  );
}

// 26. Aniki membaca saldo tetapi tidak boleh mencatat transaksi
{
  const read = await request("/rest/v1/treasury_transactions?select=id&limit=1", {
    token: aniki.access_token,
  });
  report("Aniki membaca riwayat keuangan", read.ok, `HTTP ${read.status}`);

  const write = await request("/rest/v1/rpc/record_treasury_transaction", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_account_id: putih?.id,
      p_type: "masuk",
      p_amount: 1000,
      p_description: "Coba oleh Aniki",
      p_reference: null,
    },
  });
  report("Aniki ditolak mencatat transaksi", !write.ok, `HTTP ${write.status}`);
}

// 27. Aniki tidak bisa menyetujui penarikan
{
  const r = await request("/rest/v1/rpc/decide_withdrawal", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_transaction_id: "00000000-0000-0000-0000-000000000000",
      p_approve: true,
      p_reason: null,
    },
  });
  report("Aniki ditolak menyetujui penarikan", !r.ok, `HTTP ${r.status}`);
}

// 28. Transaksi keuangan tidak bisa diubah langsung
{
  const r = await request(
    "/rest/v1/treasury_transactions?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "PATCH",
      body: { amount: 1 },
    }
  );
  report(
    "Transaksi keuangan tidak bisa diubah lewat tabel",
    !r.ok,
    `HTTP ${r.status}`
  );
}

// 29. Transaksi keuangan tidak bisa dihapus
{
  const r = await request(
    "/rest/v1/treasury_transactions?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "DELETE",
    }
  );
  report("Transaksi keuangan tidak bisa dihapus", !r.ok, `HTTP ${r.status}`);
}

// 30. Pengguna ditolak tidak melihat saldo
{
  const rejected = await login("aniki.test@jigokubara.test", "Aniki#2026!Test");
  const r = await request("/rest/v1/treasury_transactions?select=id&limit=1", {
    token: rejected.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Pengguna ditolak melihat 0 transaksi",
    r.ok && rows.length === 0,
    `baris=${rows.length}`
  );
}

// 31. View saldo mengembalikan dua akun terpisah
{
  const overview = await request(
    "/rest/v1/treasury_overview?select=code,balance",
    { token: oyabun.access_token }
  );
  const rows = Array.isArray(overview.data) ? overview.data : [];
  const putihRow = rows.find((row) => row.code === "putih");
  const merahRow = rows.find((row) => row.code === "merah");
  report(
    "View saldo memuat Uang Putih & Uang Merah",
    overview.ok &&
      Boolean(putihRow) &&
      Boolean(merahRow) &&
      Number.isFinite(Number(putihRow?.balance)) &&
      Number.isFinite(Number(merahRow?.balance)),
    `putih=${putihRow?.balance}, merah=${merahRow?.balance}`
  );
}

// ------------------------------------------------------------
// Fase 5 — Setoran Wajib & Payroll
// ------------------------------------------------------------
// 32. Aniki tidak bisa mengatur aturan setoran
{
  const r = await request("/rest/v1/rpc/save_deposit_rule", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_item_id: firstItem[0]?.id,
      p_target_quantity: 10,
      p_period: "mingguan",
      p_is_active: true,
      p_note: null,
    },
  });
  report("Aniki ditolak mengatur aturan setoran", !r.ok, `HTTP ${r.status}`);
}

// 33. Aniki tidak bisa memverifikasi setoran
{
  const r = await request("/rest/v1/rpc/verify_deposit", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_deposit_id: "00000000-0000-0000-0000-000000000000",
      p_approve: true,
      p_reason: null,
    },
  });
  report("Aniki ditolak memverifikasi setoran", !r.ok, `HTTP ${r.status}`);
}

// 34. Aniki tidak bisa membayar payroll
{
  const r = await request("/rest/v1/rpc/pay_payroll", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_user_id: aniki.user.id,
      p_note: null,
      p_deposit_ids: null,
    },
  });
  report("Aniki ditolak membayar payroll", !r.ok, `HTTP ${r.status}`);
}

// 35. Setoran tidak bisa diubah atau dihapus
{
  const patch = await request(
    "/rest/v1/deposits?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "PATCH",
      body: { quantity: 1 },
    }
  );
  report("Setoran tidak bisa diubah lewat tabel", !patch.ok, `HTTP ${patch.status}`);

  const del = await request(
    "/rest/v1/deposits?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "DELETE",
    }
  );
  report("Setoran tidak bisa dihapus", !del.ok, `HTTP ${del.status}`);
}

// 36. Anggota hanya melihat setoran sendiri
{
  const r = await request("/rest/v1/deposits?select=id,user_id", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota hanya melihat setoran sendiri",
    r.ok && rows.every((row) => row.user_id === aniki.user.id),
    `baris=${rows.length}`
  );
}

// 37. Anggota hanya melihat baris pendapatannya sendiri
{
  const r = await request("/rest/v1/earnings_overview?select=user_id", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota hanya melihat pendapatan sendiri",
    r.ok && rows.length === 1 && rows[0]?.user_id === aniki.user.id,
    `baris=${rows.length}`
  );
}

// 38. Waka melihat rekap pendapatan seluruh anggota
{
  const r = await request("/rest/v1/earnings_overview?select=user_id", {
    token: waka.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Waka melihat rekap pendapatan semua anggota",
    r.ok && rows.length >= 3,
    `baris=${rows.length}`
  );
}

// 39. Aniki tidak bisa mengelola resep crafting (butuh catalog.manage)
{
  const r = await request("/rest/v1/rpc/save_crafting_recipe", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_id: null,
      p_name: "Resep Uji Keamanan",
      p_description: null,
      p_output_item_id: "00000000-0000-0000-0000-000000000000",
      p_output_quantity: 1,
      p_ingredients: [],
      p_is_active: true,
      p_sort_order: 0,
    },
  });
  report(
    "Aniki ditolak membuat resep crafting",
    !r.ok && r.status === 403,
    `HTTP ${r.status}`
  );
}

// 40. Aniki tidak bisa menyetujui permintaan crafting (butuh orders.review)
{
  const r = await request("/rest/v1/rpc/decide_crafting", {
    token: aniki.access_token,
    method: "POST",
    body: {
      p_request_id: "00000000-0000-0000-0000-000000000000",
      p_approve: true,
      p_reason: null,
    },
  });
  report("Aniki ditolak menyetujui crafting", !r.ok, `HTTP ${r.status}`);
}

// 41. Anggota hanya melihat permintaan crafting sendiri
{
  const r = await request("/rest/v1/crafting_requests?select=id,user_id", {
    token: aniki.access_token,
  });
  const rows = Array.isArray(r.data) ? r.data : [];
  report(
    "Anggota hanya melihat crafting sendiri",
    r.ok && rows.every((row) => row.user_id === aniki.user.id),
    `baris=${rows.length}`
  );
}

// 42. Waka melihat seluruh permintaan crafting
{
  const r = await request("/rest/v1/crafting_requests?select=id,user_id", {
    token: waka.access_token,
  });
  report("Waka membaca seluruh antrean crafting", r.ok, `HTTP ${r.status}`);
}

// 43. Permintaan crafting tidak bisa diubah atau dihapus lewat tabel
{
  const patch = await request(
    "/rest/v1/crafting_requests?id=neq.00000000-0000-0000-0000-000000000000",
    {
      token: oyabun.access_token,
      method: "PATCH",
      body: { status: "disetujui" },
    }
  );
  report(
    "Permintaan crafting tidak bisa diubah lewat tabel",
    !patch.ok,
    `HTTP ${patch.status}`
  );

  const del = await request(
    "/rest/v1/crafting_requests?id=neq.00000000-0000-0000-0000-000000000000",
    { token: oyabun.access_token, method: "DELETE" }
  );
  report(
    "Permintaan crafting tidak bisa dihapus",
    !del.ok,
    `HTTP ${del.status}`
  );
}

console.log("=== Uji keamanan pada proyek Supabase nyata ===\n");
console.log(results.join("\n"));
console.log("");
if (failures > 0) {
  console.error(`${failures} pemeriksaan gagal.`);
  process.exit(1);
}
console.log("Semua uji keamanan lulus.");