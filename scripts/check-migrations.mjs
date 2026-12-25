// Cek migrasi Supabase mana yang belum dijalankan di proyek live.
//
// Membaca NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY dari
// .env.local (atau environment). Setiap migrasi yang mengubah skema
// setelah 0024 punya "penanda" berupa kolom yang bisa diperiksa lewat
// REST API. Jalankan: npm run check:migrations
//
// Keluar dengan kode 1 bila ada migrasi yang belum dijalankan.

import fs from "node:fs";
import path from "node:path";

function loadEnv() {
  const file = path.join(process.cwd(), ".env.local");
  const fromFile = {};

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
        continue;
      }
      const index = trimmed.indexOf("=");
      fromFile[trimmed.slice(0, index).trim()] = trimmed
        .slice(index + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
    }
  }

  return { ...fromFile, ...process.env };
}

const env = loadEnv();
const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const key = env.SUPABASE_SERVICE_ROLE_KEY ?? "";

if (!url || !key) {
  console.error(
    "NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib ada di .env.local."
  );
  process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function probe(table, column) {
  const target = column
    ? `${url}/rest/v1/${table}?select=${encodeURIComponent(column)}&limit=1`
    : `${url}/rest/v1/${table}?select=*&limit=1`;

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(target, { headers });
      const text = await res.text();

      if (res.ok) return { ok: true };

      let body = {};
      try {
        body = JSON.parse(text);
      } catch {
        body = { message: text };
      }

      const missingColumn =
        body.code === "42703" ||
        /column .* does not exist/i.test(body.message ?? "");
      const missingTable =
        body.code === "PGRST205" ||
        body.code === "42P01" ||
        /could not find the table|relation .* does not exist/i.test(
          body.message ?? ""
        );

      if (missingColumn || missingTable) return { ok: false };

      return { ok: false, error: `HTTP ${res.status}: ${body.message ?? text}` };
    } catch (error) {
      if (attempt === 4) {
        return { ok: false, error: String(error?.message ?? error) };
      }
      await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
    }
  }

  return { ok: false, error: "tidak dapat dihubungi" };
}

async function probeRpcRemoved(rpc) {
  const target = `${url}/rest/v1/rpc/${rpc.name}`;

  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(target, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(rpc.args),
      });
      const text = await res.text();

      if (res.ok) return { ok: false };
      if (rpc.removedWhen.test(text)) return { ok: true };
      // Galat lain (mis. izin) berarti fungsi masih ada.
      return { ok: false };
    } catch (error) {
      if (attempt === 4) {
        return { ok: false, error: String(error?.message ?? error) };
      }
      await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
    }
  }

  return { ok: false, error: "tidak dapat dihubungi" };
}

// Urut dari migrasi terlama. `column: null` berarti memeriksa tabel.
const MARKERS = [
  {
    file: "20261210002500_deposit_payment.sql",
    label: "Status pembayaran setoran (lunas/hutang)",
    table: "deposits",
    column: "payment_status",
  },
  {
    file: "20261210003700_craft_actual_output.sql",
    label: "Laporan hasil crafting (hasil nyata)",
    table: "crafting_requests",
    column: "actual_output_quantity",
  },
  {
    file: "20261210003800_business_deals.sql",
    label: "Modul bisnis antar kelompok",
    table: "business_deals",
    column: null,
  },
  {
    file: "20261210004200_business_money.sql",
    label: "Uang pada transaksi bisnis",
    table: "business_deals",
    column: "money_amount",
  },
  {
    file: "20261210004300_preorder.sql",
    label: "Preorder senjata",
    table: "order_items",
    column: "is_preorder",
  },
  {
    file: "20261210004600_order_income.sql",
    label: "Pemasukan withdraw otomatis",
    table: "treasury_transactions",
    column: "order_id",
  },
  {
    file: "20261210004700_deposit_single_proof.sql",
    label: "Bukti setoran satu barang",
    table: "deposits",
    column: "proof_path",
  },
  {
    file: "20261210004800_crafting_proof.sql",
    label: "Bukti gambar laporan crafting",
    table: "crafting_requests",
    column: "proof_path",
  },
  {
    file: "20261210004900_crafting_ingredient_order.sql",
    label: "Urutan bahan resep (drag)",
    table: "crafting_recipe_ingredients",
    column: "order_index",
  },
  {
    file: "20261210005100_deposit_payment_treasury.sql",
    label: "Pembayaran setoran memotong saldo brankas",
    table: "treasury_transactions",
    column: "deposit_id",
  },
  {
    file: "20261210005200_announcement_popup.sql",
    label: "Popup pengumuman",
    table: "announcements",
    column: "is_popup",
  },
  {
    file: "20261210005300_profile_notifications.sql",
    label: "Pemberitahuan anggota (waktu baca)",
    table: "profiles",
    column: "notifications_seen_at",
  },
  {
    file: "20261210005400_lock_profile_identity.sql",
    label: "Nama IC & username terkunci (RPC update_my_profile dihapus)",
    // Penanda: fungsi update_my_profile(text,text) sudah tidak ada, dan
    // kolom 0053 sudah ada (tanpa 0053, 0054 hanya mengunci trigger).
    table: "profiles",
    column: "notifications_seen_at",
    checkRpc: {
      name: "update_my_profile",
      args: { p_ic_name: "x", p_username: "abc" },
      // RPC dianggap sudah dihapus bila PostgREST tidak menemukan fungsinya.
      removedWhen: /could not find the function|does not exist|schema cache/i,
    },
  },
  {
    file: "20261210005500_payroll_debt_offset.sql",
    label: "Potong hutang otomatis di Payroll",
    table: "orders",
    column: "paid_bersih",
  },
];

const pending = [];
let explicitError = null;

console.log(`Memeriksa ${MARKERS.length} penanda migrasi di ${url} ...\n`);

for (const marker of MARKERS) {
  let result;
  if (marker.checkRpc) {
    const columnOk = await probe(marker.table, marker.column);
    if (!columnOk.ok) {
      result = columnOk;
    } else {
      result = await probeRpcRemoved(marker.checkRpc);
    }
  } else {
    result = await probe(marker.table, marker.column);
  }
  const target = marker.checkRpc
    ? `rpc ${marker.checkRpc.name} dihapus`
    : marker.column
      ? `${marker.table}.${marker.column}`
      : marker.table;

  if (result.ok) {
    console.log(`  OK      ${marker.file}`);
  } else if (result.error) {
    console.log(`  ERROR   ${marker.file}  (${result.error})`);
    explicitError = result.error;
    pending.push(marker);
  } else {
    console.log(`  BELUM   ${marker.file}  -> ${marker.label} [${target}]`);
    pending.push(marker);
  }
}

console.log("");

if (pending.length === 0) {
  console.log("Semua migrasi yang diperiksa sudah dijalankan.");
  process.exit(0);
}

if (explicitError) {
  console.error(
    "Sebagian pemeriksaan gagal karena galat koneksi/izin. Coba lagi setelah jaringan stabil."
  );
  process.exit(1);
}

console.log(
  `${pending.length} migrasi belum dijalankan. Jalankan supabase/apply_all.sql di Supabase SQL Editor (atau file berikut satu per satu):`
);
for (const marker of pending) {
  console.log(`  - supabase/migrations/${marker.file}`);
}
process.exit(1);
