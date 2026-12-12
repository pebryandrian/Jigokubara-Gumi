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

/**
 * Beberapa jaringan (terutama seluler) sesekali gagal menghubungi Supabase
 * dalam sekali coba. Percobaan ulang singkat membuat hasil pemeriksaan
 * mencerminkan keadaan proyek, bukan gangguan koneksi sesaat.
 */
async function fetchWithRetry(input, init, attempts = 3) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(input, {
        ...init,
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status < 500 || attempt === attempts) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 800 * attempt));
  }

  throw lastError;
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
    const response = await fetchWithRetry(`${url}/auth/v1/settings`, {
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
      "/rest/v1/items?select=id&limit=200",
      secret
    );
    check(
      "Seed 65 barang katalog",
      response.ok && Array.isArray(body) && body.length === 65,
      `HTTP ${response.status}, jumlah=${Array.isArray(body) ? body.length : "?"}`
    );
  } catch (error) {
    check("Seed 65 barang katalog", false, error.message);
  }

  try {
    const [itemsRes, stockRes] = await Promise.all([
      getJson("/rest/v1/items?select=name,min_stock&limit=200", secret),
      getJson("/rest/v1/item_stock?select=name,is_bundle&limit=200", secret),
    ]);
    const rows = Array.isArray(itemsRes.body) ? itemsRes.body : [];
    const stockRows = Array.isArray(stockRes.body) ? stockRes.body : [];
    // Paket setoran tidak punya stok sendiri, jadi ambangnya boleh 0.
    const bundleNames = new Set(
      stockRows.filter((row) => row.is_bundle).map((row) => row.name)
    );
    const withoutThreshold = rows.filter(
      (row) =>
        Number(row.min_stock) === 0 && !bundleNames.has(row.name)
    );
    const bundleWithThreshold = rows.filter(
      (row) => Number(row.min_stock) > 0 && bundleNames.has(row.name)
    );
    check(
      "Ambang stok minimum terisi untuk semua barang non-paket",
      itemsRes.response.ok &&
        stockRes.response.ok &&
        rows.length > 0 &&
        withoutThreshold.length === 0 &&
        bundleWithThreshold.length === 0,
      `HTTP ${itemsRes.response.status}, kosong=${withoutThreshold.length}` +
        (withoutThreshold.length
          ? ` (${withoutThreshold.map((row) => row.name).join(", ")})`
          : "")
    );
  } catch (error) {
    check(
      "Ambang stok minimum terisi untuk semua barang non-paket",
      false,
      error.message
    );
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_stock?select=stock_status&limit=200",
      secret
    );
    const valid = ["tersedia", "menipis", "habis"];
    check(
      "View item_stock menghitung status stok",
      response.ok &&
        Array.isArray(body) &&
        body.length === 65 &&
        body.every((row) => valid.includes(row.stock_status)),
      `HTTP ${response.status}, jumlah=${Array.isArray(body) ? body.length : "?"}`
    );
  } catch (error) {
    check("View item_stock menghitung status stok", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_stock?select=name,is_bundle&limit=200",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const bundle = rows.find((row) => row.name === "Paketan Tambang");
    check(
      "Paketan Tambang ditandai is_bundle",
      response.ok && bundle?.is_bundle === true,
      `HTTP ${response.status}, is_bundle=${String(bundle?.is_bundle)}`
    );
  } catch (error) {
    check("Paketan Tambang ditandai is_bundle", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/items?select=name,unit,image_path&name=in.(Paketan%20Jamur,Paketan%20Singkong,Paketan%20Borax)",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    check(
      "Paketan Jamur/Singkong/Borax memakai satuan pcs",
      response.ok && rows.length === 3 && rows.every((row) => row.unit === "pcs"),
      `HTTP ${response.status}, satuan=${rows.map((row) => row.unit).join(", ")}`
    );
  } catch (error) {
    check("Paketan Jamur/Singkong/Borax memakai satuan pcs", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/items?select=name,image_path&image_path=not.is.null&limit=200",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const expected = {
      "Peluru .50 BMG": "ammo-50bmg.webp",
      "Peluru 7.62x39": "ammo-762x39.webp",
      "Peluru .44 Magnum": "44magnum-ammo.webp",
      "Peluru .22 Long Rifle": "ammo-22longrifle.webp",
      "Alat Peretas": "microchip.webp",
      "Bibit Singkong": "bibit-singkong.webp",
      "Singkong Mentah": "singkong-mentah.webp",
      "Paketan Jamur": "paketan-jamur.webp",
      "Paketan Singkong": "paketan-singkong.webp",
      "Paketan Borax": "paketan-borax.webp",
    };
    const byName = new Map(rows.map((row) => [row.name, row.image_path]));
    const wrong = Object.entries(expected).filter(
      ([name, file]) => byName.get(name) !== `/images/item-inventory/${file}`
    );
    check(
      "Ikon barang terpasang sesuai pemetaan",
      // Jumlah bisa bertambah bila ikon diisi manual lewat Kelola Barang,
      // jadi yang dijaga adalah pemetaan wajibnya, bukan angka pasti.
      response.ok && rows.length >= 53 && wrong.length === 0,
      `HTTP ${response.status}, berikon=${rows.length}` +
        (wrong.length ? `, salah=${wrong.map(([name]) => name).join(", ")}` : "")
    );
  } catch (error) {
    check("Ikon barang terpasang sesuai pemetaan", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_bundle_contents?select=quantity,component:items!item_bundle_contents_component_item_id_fkey(name)",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const map = new Map(rows.map((row) => [row.component?.name, row.quantity]));
    check(
      "Isi Paketan Tambang 21 Emas / 42 Besi / 56 Tembaga",
      response.ok &&
        map.get("Emas") === 21 &&
        map.get("Besi") === 42 &&
        map.get("Tembaga") === 56,
      `HTTP ${response.status}, ${[...map.entries()].map(([k, v]) => `${k}=${v}`).join(", ")}`
    );
  } catch (error) {
    check("Isi Paketan Tambang 21 Emas / 42 Besi / 56 Tembaga", false, error.message);
  }

  for (const table of [
    ["crafting_recipes", "Tabel crafting_recipes"],
    ["crafting_recipe_ingredients", "Tabel crafting_recipe_ingredients"],
    ["crafting_requests", "Tabel crafting_requests"],
    ["crafting_request_items", "Tabel crafting_request_items"],
    ["item_bundle_contents", "Tabel item_bundle_contents"],
  ]) {
    try {
      const { response } = await getJson(`/rest/v1/${table[0]}?select=id&limit=1`, secret);
      check(table[1], response.ok, `HTTP ${response.status}`);
    } catch (error) {
      check(table[1], false, error.message);
    }
  }

  try {
    const response = await fetch(`${url}/rest/v1/`, {
      headers: serverHeaders(secret),
    });
    const spec = response.ok ? await response.json() : null;
    const paths = Object.keys(spec?.paths ?? {});
    const rpcs = [
      "save_crafting_recipe",
      "submit_crafting",
      "decide_crafting",
      "cancel_crafting",
    ];
    const missing = rpcs.filter((rpc) => !paths.includes(`/rpc/${rpc}`));
    check(
      "RPC crafting terdaftar di PostgREST",
      response.ok && missing.length === 0,
      `HTTP ${response.status}` + (missing.length ? `, hilang=${missing.join(", ")}` : "")
    );
  } catch (error) {
    check("RPC crafting terdaftar di PostgREST", false, error.message);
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
      "View item_stock: stok dalam pcs, harga per paket",
      response.ok &&
        bulu?.is_sellable === false &&
        bulu?.sell_price === null &&
        Number(bulu?.pack_size) === 100 &&
        Number(bulu?.available_pcs) === Number(bulu?.physical_stock) &&
        python?.is_sellable === true,
      `HTTP ${response.status}, bulu=${JSON.stringify(bulu ?? null)}`
    );
  } catch (error) {
    check("View item_stock: stok dalam pcs, harga per paket", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/items?select=name,bundle_kind,is_sellable&bundle_kind=eq.withdraw",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const names = rows.map((row) => row.name).sort();
    check(
      "Tiga paket withdraw terdaftar",
      response.ok &&
        rows.length === 3 &&
        names.join(", ") === "FULL SET, PAKET PYTHON, PAKET SMG MK2" &&
        rows.every((row) => row.is_sellable),
      `HTTP ${response.status}, paket=${names.join(", ")}`
    );
  } catch (error) {
    check("Tiga paket withdraw terdaftar", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/items?select=name,bundle_kind&name=eq.Paketan%20Tambang",
      secret
    );
    const row = Array.isArray(body) ? body[0] : null;
    check(
      "Paketan Tambang tetap paket setoran",
      response.ok && row?.bundle_kind === "deposit",
      `HTTP ${response.status}, kind=${String(row?.bundle_kind)}`
    );
  } catch (error) {
    check("Paketan Tambang tetap paket setoran", false, error.message);
  }

  try {
    const { response, body } = await getJson(
      "/rest/v1/item_bundle_contents?select=quantity,bundle:items!item_bundle_contents_bundle_item_id_fkey(name,pack_contents),component:items!item_bundle_contents_component_item_id_fkey(name)&limit=200",
      secret
    );
    const rows = Array.isArray(body) ? body : [];
    const counts = rows.reduce((acc, row) => {
      const name = row.bundle?.name;
      if (name) acc[name] = (acc[name] ?? 0) + 1;
      return acc;
    }, {});
    const python = rows
      .filter((row) => row.bundle?.name === "PAKET PYTHON")
      .map((row) => `${row.component?.name}=${row.quantity}`)
      .sort()
      .join(", ");
    check(
      "Isi paket withdraw lengkap",
      response.ok &&
        counts["PAKET PYTHON"] === 3 &&
        counts["PAKET SMG MK2"] === 3 &&
        counts["FULL SET"] === 5 &&
        python === "Medium Armor=2, PYTHON=1, Peluru .44 Magnum=50",
      `HTTP ${response.status}, PAKET PYTHON: ${python}`
    );
  } catch (error) {
    check("Isi paket withdraw lengkap", false, error.message);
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