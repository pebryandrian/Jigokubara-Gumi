import fs from "node:fs";
import path from "node:path";

const envPath = path.join(process.cwd(), ".env.local");

function loadEnv(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`File ${file} tidak ditemukan.`);
  }

  const values = {};

  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    const key = trimmed.slice(0, index).trim();
    const value = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    values[key] = value;
  }

  return values;
}

const env = loadEnv(envPath);
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const secret = env.SUPABASE_SERVICE_ROLE_KEY ?? "";

let failures = 0;

function check(name, condition, detail = "") {
  console.log(`${condition ? "LULUS" : "GAGAL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures += 1;
}

function serverHeaders(key) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "User-Agent": "jigokubara-setup-check/1.0",
  };
}

async function get(pathname, key) {
  return fetch(`${url}${pathname}`, {
    headers: serverHeaders(key),
  });
}

async function getJson(pathname, key) {
  const response = await get(pathname, key);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { response, body };
}

console.log("Memeriksa konfigurasi Supabase…\n");

check(
  "NEXT_PUBLIC_SUPABASE_URL berformat Project URL",
  /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url),
  url || "(kosong)"
);

if (url) {
  check(
    "Publishable/anon key terisi",
    anon.length > 20,
    anon.startsWith("sb_publishable_") ? "format baru" : "format lama/JWT"
  );
  check(
    "Secret/service key terisi",
    secret.length > 20,
    secret.startsWith("sb_secret_") ? "format baru" : "format lama/JWT"
  );

  try {
    const response = await fetch(`${url}/auth/v1/settings`, {
      headers: { apikey: anon, "User-Agent": "jigokubara-setup-check/1.0" },
    });
    const settings = response.ok ? await response.json() : null;

    check("Koneksi Auth Supabase", response.ok, `HTTP ${response.status}`);

    if (settings) {
      console.log(`        Email provider : ${settings.external?.email}`);
      console.log(`        Discord provider: ${settings.external?.discord}`);
      console.log(`        Konfirmasi email: ${settings.mailer_autoconfirm ? "nonaktif" : "AKTIF"}`);
    }
  } catch (error) {
    check("Koneksi Auth Supabase", false, error.message);
  }

  try {
    const { response, body } = await getJson("/rest/v1/ranks?select=name", secret);
    check("Tabel ranks dapat dibaca", response.ok && Array.isArray(body), `HTTP ${response.status}`);
    if (response.ok && Array.isArray(body)) {
      const names = body.map((row) => row.name).sort().join(", ");
      check("Seed jabatan Oyabun, Waka & Aniki", names === "Aniki, Oyabun, Waka", names);
    }
  } catch (error) {
    check("Tabel ranks dapat dibaca", false, error.message);
  }

  try {
    const { response, body } = await getJson("/rest/v1/permissions?select=code", secret);
    check(
      "Seed 15 permission",
      response.ok && Array.isArray(body) && body.length === 15,
      `HTTP ${response.status}, jumlah=${Array.isArray(body) ? body.length : "?"}`
    );
  } catch (error) {
    check("Seed 15 permission", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/organization_settings?select=key,value",
      secret
    );
    check(
      "organization_settings.org_name",
      response.ok &&
        Array.isArray(body) &&
        body.some((row) => row.key === "org_name"),
      `HTTP ${response.status}`
    );
  } catch (error) {
    check("organization_settings.org_name", false, error.message);
  }

  for (const [table, label, column] of [
    ["profiles", "Tabel profiles", "id"],
    ["activity_logs", "Tabel activity_logs", "id"],
    ["active_member_directory", "View active_member_directory", "id"],
    ["categories", "Tabel categories", "id"],
    ["items", "Tabel items", "id"],
    ["stock_movements", "Tabel stock_movements", "id"],
    ["item_stock", "View item_stock", "id"],
    ["orders", "Tabel orders", "id"],
    ["order_items", "Tabel order_items", "id"],
    ["treasury_accounts", "Tabel treasury_accounts", "id"],
    ["treasury_transactions", "Tabel treasury_transactions", "id"],
    ["treasury_overview", "View treasury_overview", "id"],
    ["deposit_rules", "Tabel deposit_rules", "id"],
    ["deposits", "Tabel deposits", "id"],
    ["payrolls", "Tabel payrolls", "id"],
    ["earnings_overview", "View earnings_overview", "user_id"],
  ]) {
    try {
      const { response } = await getJson(
        `/rest/v1/${table}?select=${column}&limit=1`,
        secret
      );
      check(label, response.ok, `HTTP ${response.status}`);
    } catch (error) {
      check(label, false, error.message);
    }
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/categories?select=name&order=sort_order.asc",
      secret
    );
    const expected = [
      "Disnaker",
      "Barang Haram",
      "Prepare",
      "Attachment",
      "Alat Rampok/Heist",
    ];
    const names = Array.isArray(body) ? body.map((row) => row.name) : [];
    check(
      "Seed 5 kategori brankas",
      response.ok &&
        names.length === 5 &&
        expected.every((name) => names.includes(name)),
      `HTTP ${response.status}, kategori=${names.join(", ")}`
    );
  } catch (error) {
    check("Seed 5 kategori brankas", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/items?select=id&limit=100",
      secret
    );
    check(
      "Seed 54 barang katalog PRD",
      response.ok && Array.isArray(body) && body.length === 54,
      `HTTP ${response.status}, jumlah=${Array.isArray(body) ? body.length : "?"}`
    );
  } catch (error) {
    check("Seed 54 barang katalog PRD", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_stock?select=stock_status&limit=100",
      secret
    );
    const valid = ["tersedia", "menipis", "habis"];
    check(
      "View item_stock menghitung status stok",
      response.ok &&
        Array.isArray(body) &&
        body.length === 54 &&
        body.every((row) => valid.includes(row.stock_status)),
      `HTTP ${response.status}`
    );
  } catch (error) {
    check("View item_stock menghitung status stok", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_stock?select=name,is_sellable,pack_size,physical_stock,available_pcs,sell_price&limit=100",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const bulu = rows.find((row) => row.name === "Bulu Ayam");
    const python = rows.find((row) => row.name === "PYTHON");
    check(
      "View item_stock memuat mode jual/setor dan stok pcs",
      response.ok &&
        bulu?.is_sellable === false &&
        bulu?.sell_price === null &&
        Number(bulu?.pack_size) === 100 &&
        Number(bulu?.available_pcs) ===
          Number(bulu?.pack_size) * Number(bulu?.physical_stock) &&
        python?.is_sellable === true,
      `HTTP ${response.status}, bulu=${JSON.stringify(bulu ?? null)}`
    );
  } catch (error) {
    check("View item_stock memuat mode jual/setor dan stok pcs", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/treasury_accounts?select=code,name&order=sort_order.asc",
      secret
    );
    const codes = Array.isArray(body) ? body.map((row) => row.code) : [];
    check(
      "Seed 2 akun saldo treasury",
      response.ok &&
        codes.length === 2 &&
        codes.includes("putih") &&
        codes.includes("merah"),
      `HTTP ${response.status}, akun=${codes.join(", ")}`
    );
  } catch (error) {
    check("Seed 2 akun saldo treasury", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/treasury_overview?select=code,balance",
      secret
    );
    check(
      "View treasury_overview mengembalikan saldo numerik",
      response.ok &&
        Array.isArray(body) &&
        body.length === 2 &&
        body.every((row) => Number.isFinite(Number(row.balance))),
      `HTTP ${response.status}`
    );
  } catch (error) {
    check("View treasury_overview mengembalikan saldo numerik", false, error.message);
  }

  try {
    const response = await fetch(`${url}/rest/v1/rpc/is_username_available`, {
      method: "POST",
      headers: {
        ...serverHeaders(anon),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_username: "__cek_ketersediaan__" }),
    });
    const body = response.ok ? await response.json() : null;
    check(
      "RPC is_username_available",
      response.ok && typeof body === "boolean",
      `HTTP ${response.status}`
    );
  } catch (error) {
    check("RPC is_username_available", false, error.message);
  }

  try {
    const response = await fetch(
      `${url}/auth/v1/admin/users?page=1&per_page=200`,
      { headers: serverHeaders(secret) }
    );
    const body = response.ok ? await response.json() : null;
    check(
      "Akses Auth Admin dengan secret key",
      response.ok && Array.isArray(body?.users),
      `HTTP ${response.status}`
    );
    if (Array.isArray(body?.users)) {
      const confirmed = body.users.filter((user) => user.email_confirmed_at).length;
      console.log(`        Auth user: ${body.users.length} total, ${confirmed} terkonfirmasi`);
    }
  } catch (error) {
    check("Akses Auth Admin dengan secret key", false, error.message);
  }
}

console.log("");
if (failures > 0) {
  console.error(`${failures} pemeriksaan gagal.`);
  process.exit(1);
}

console.log("Semua pemeriksaan Supabase lulus.");