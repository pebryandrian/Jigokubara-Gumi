// Uji pembentuk pesan webhook Discord (src/lib/discord-format.ts) tanpa jaringan.
import assert from "node:assert/strict";
import {
  buildEventEmbed,
  buildEventWebhookBody,
  buildQueueEmbed,
  buildQueueWebhookBody,
  buildTestWebhookBody,
  formatQueueLines,
  isDiscordWebhookUrl,
} from "../src/lib/discord-format.ts";
import {
  buildRecapPayload,
  resolveRecapPeriod,
  wibToday,
} from "../src/lib/discord-recap.ts";

let checks = 0;

function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS  ${name}`);
}

const NOW = new Date("2026-12-21T10:00:00.000Z");

const basePayload = {
  kind: "withdraw",
  actor: { name: "Jon De La Cruz", username: "jon", rank: "Aniki" },
  lines: ["Paketan Borax × 300 Pcs", "Senjata Revolver × 1 Pcs"],
  fields: [
    { name: "Uang Putih", value: "$KK490.000" },
    { name: "Pembayaran", value: "Lunas" },
  ],
  note: "Ambil di markas malam ini",
  url: "https://jigokubara-gumi.vercel.app/persetujuan?tab=withdraw",
};

check("URL webhook Discord yang sah dikenali", () => {
  assert.equal(
    isDiscordWebhookUrl("https://discord.com/api/webhooks/123456789012345678/abcDEF-_123"),
    true
  );
  assert.equal(isDiscordWebhookUrl("https://discordapp.com/api/webhooks/1/token"), true);
  assert.equal(
    isDiscordWebhookUrl("https://ptb.discord.com/api/webhooks/1/token"),
    true
  );
});

check("URL bukan webhook Discord ditolak", () => {
  assert.equal(isDiscordWebhookUrl("http://discord.com/api/webhooks/1/token"), false);
  assert.equal(isDiscordWebhookUrl("https://evil.example/api/webhooks/1/token"), false);
  assert.equal(isDiscordWebhookUrl("https://discord.com/api/webhooks/1"), false);
  assert.equal(isDiscordWebhookUrl(""), false);
  assert.equal(isDiscordWebhookUrl("https://discord.com/api/webhooks/abc/token"), false);
});

check("baris barang dibatasi 10 baris", () => {
  const lines = Array.from({ length: 12 }, (_, i) => `Barang ${i + 1}`);
  const text = formatQueueLines(lines);
  const rows = text.split("\n");
  assert.equal(rows.length, 11);
  assert.equal(rows[0], "• Barang 1");
  assert.equal(rows[9], "• Barang 10");
  assert.equal(rows[10], "+2 lainnya");
});

check("baris kosong menjadi tanda strip", () => {
  assert.equal(formatQueueLines([]), "—");
  assert.equal(formatQueueLines(["  ", ""]), "—");
});

check("nilai field sangat panjang dipotong <= 1024", () => {
  const text = formatQueueLines(["x".repeat(5000)]);
  assert.equal(text.length, 1024);
  assert.equal(text.endsWith("…"), true);
});

check("embed withdraw lengkap", () => {
  const embed = buildQueueEmbed(basePayload, NOW);
  assert.equal(embed.title, "Permintaan Withdraw Baru");
  assert.equal(embed.url, basePayload.url);
  assert.equal(embed.timestamp, NOW.toISOString());
  assert.equal(embed.footer.text, "Jigokubara-Gumi · Antrean Persetujuan");
  assert.deepEqual(
    embed.fields.map((f) => f.name),
    ["Anggota", "Barang", "Uang Putih", "Pembayaran", "Catatan"]
  );
  assert.equal(embed.fields[0].value, "Jon De La Cruz (@jon) · Aniki");
  assert.equal(
    embed.fields[1].value,
    "• Paketan Borax × 300 Pcs\n• Senjata Revolver × 1 Pcs"
  );
  assert.equal(embed.fields[4].value, "Ambil di markas malam ini");
});

check("preorder memakai judul khusus", () => {
  const embed = buildQueueEmbed({ ...basePayload, preorder: true }, NOW);
  assert.equal(embed.title, "Permintaan Preorder Baru");
});

check("tanpa jabatan dan tanpa catatan", () => {
  const embed = buildQueueEmbed(
    {
      ...basePayload,
      actor: { name: "Tanpa Rank", username: "tanpa", rank: null },
      note: "   ",
    },
    NOW
  );
  assert.equal(embed.fields[0].value, "Tanpa Rank (@tanpa)");
  assert.equal(
    embed.fields.some((f) => f.name === "Catatan"),
    false
  );
});

check("judul tiap jenis antrean", () => {
  const titles = {};
  for (const kind of ["setoran", "crafting", "bisnis"]) {
    titles[kind] = buildQueueEmbed({ ...basePayload, kind, fields: [], note: null }, NOW).title;
  }
  assert.deepEqual(titles, {
    setoran: "Laporan Setoran Wajib Baru",
    crafting: "Laporan Crafting Baru",
    bisnis: "Transaksi Bisnis Baru",
  });
});

check("crafting memakai label Detail", () => {
  const embed = buildQueueEmbed({ ...basePayload, kind: "crafting", note: null }, NOW);
  assert.equal(embed.fields[1].name, "Detail");
});

check("catatan panjang dipotong <= 500", () => {
  const embed = buildQueueEmbed({ ...basePayload, note: "y".repeat(1200) }, NOW);
  const note = embed.fields.find((f) => f.name === "Catatan");
  assert.equal(note.value.length, 500);
  assert.equal(note.value.endsWith("…"), true);
});

check("mention role ditambahkan bila ID angka", () => {
  const body = buildQueueWebhookBody(basePayload, {
    mentionRoleId: "123456789012345678",
    now: NOW,
  });
  assert.equal(body.content, "<@&123456789012345678>");
  assert.deepEqual(body.allowed_mentions, { parse: ["roles"] });
  assert.equal(body.username, "Jigokubara-Gumi");
  assert.equal(body.embeds.length, 1);
});

check("mention role tidak valid diabaikan", () => {
  const body = buildQueueWebhookBody(basePayload, {
    mentionRoleId: "@everyone",
    now: NOW,
  });
  assert.equal("content" in body, false);
});

check("pesan uji", () => {
  const body = buildTestWebhookBody("https://jigokubara-gumi.vercel.app/", {
    mentionRoleId: null,
    now: NOW,
  });
  const embed = body.embeds[0];
  assert.equal(embed.title, "Uji Notifikasi Discord");
  assert.equal(embed.url, "https://jigokubara-gumi.vercel.app/persetujuan");
  assert.equal(embed.description.includes("Webhook tersambung"), true);
  assert.equal(body.username, "Jigokubara-Gumi");
  assert.equal("content" in body, false);
});

const eventBase = {
  title: "Withdraw Disetujui",
  tone: "approved",
  actor: { name: "Jon De La Cruz", username: "jon", rank: "Aniki" },
  lines: ["Paketan Borax × 300 Pcs"],
  fields: [{ name: "Uang Putih", value: "$KK490.000" }],
  url: "https://jigokubara-gumi.vercel.app/orders",
};

check("embed kejadian: judul, warna, footer, field", () => {
  const embed = buildEventEmbed(eventBase, NOW);
  assert.equal(embed.title, "Withdraw Disetujui");
  assert.equal(embed.color, 0x34d399);
  assert.equal(embed.footer.text, "Jigokubara-Gumi · Notifikasi");
  assert.equal(embed.url, eventBase.url);
  assert.equal(embed.timestamp, NOW.toISOString());
  assert.deepEqual(
    embed.fields.map((f) => f.name),
    ["Anggota", "Barang", "Uang Putih"]
  );
  assert.equal(embed.fields[0].value, "Jon De La Cruz (@jon) · Aniki");
  assert.equal(embed.fields[1].value, "• Paketan Borax × 300 Pcs");
  assert.equal("description" in embed, false);
});

check("warna tiap nada kejadian", () => {
  const colors = {};
  for (const tone of ["approved", "rejected", "info", "gold"]) {
    colors[tone] = buildEventEmbed({ ...eventBase, tone }, NOW).color;
  }
  assert.deepEqual(colors, {
    approved: 0x34d399,
    rejected: 0xf87171,
    info: 0x60a5fa,
    gold: 0xc5a133,
  });
});

check("kejadian tanpa mention role secara bawaan", () => {
  const body = buildEventWebhookBody(eventBase, {
    mentionRoleId: "123456789012345678",
    now: NOW,
  });
  assert.equal("content" in body, false);
  assert.deepEqual(body.allowed_mentions, { parse: ["roles"] });
});

check("kejadian dengan mention: true memasang role", () => {
  const body = buildEventWebhookBody(eventBase, {
    mentionRoleId: "123456789012345678",
    mention: true,
    now: NOW,
  });
  assert.equal(body.content, "<@&123456789012345678>");
});

check("kejadian: aktor opsional, label Detail, deskripsi dipotong 600", () => {
  const embed = buildEventEmbed(
    {
      title: "Pengumuman Baru",
      tone: "gold",
      description: "z".repeat(1500),
      lines: ["Resep: Small Armor 1Hilux"],
      linesLabel: "Detail",
      fields: [{ name: "Judul", value: "TASK DESEMBER" }],
      url: "https://jigokubara-gumi.vercel.app/announcements",
    },
    NOW
  );
  assert.equal(embed.description.length, 600);
  assert.equal(embed.description.endsWith("…"), true);
  assert.equal(
    embed.fields.some((f) => f.name === "Anggota"),
    false
  );
  assert.equal(embed.fields[0].name, "Detail");
  assert.equal(embed.fields[1].value, "TASK DESEMBER");
});

check("kejadian tanpa baris tidak menambah field Barang", () => {
  const embed = buildEventEmbed(
    {
      title: "Pendaftaran Anggota Baru",
      tone: "info",
      fields: [{ name: "Calon anggota", value: "Budi (@budi)" }],
      url: "https://jigokubara-gumi.vercel.app/organization?tab=pending",
    },
    NOW
  );
  assert.deepEqual(
    embed.fields.map((f) => f.name),
    ["Calon anggota"]
  );
});

check("footer embed kejadian dapat disesuaikan", () => {
  const custom = buildEventEmbed(
    { ...eventBase, footer: "Jigokubara-Gumi · Rekap" },
    NOW
  );
  assert.equal(custom.footer.text, "Jigokubara-Gumi · Rekap");
  const fallback = buildEventEmbed({ ...eventBase, footer: "   " }, NOW);
  assert.equal(fallback.footer.text, "Jigokubara-Gumi · Notifikasi");
});

check("wibToday mengikuti batas hari WIB", () => {
  assert.equal(wibToday(new Date("2026-12-20T16:59:59.000Z")), "2026-12-20");
  assert.equal(wibToday(new Date("2026-12-20T17:00:00.000Z")), "2026-12-21");
});

check("periode rekap mingguan: 7 hari penuh sebelum hari ini", () => {
  const period = resolveRecapPeriod("mingguan", "2026-12-21");
  assert.equal(period.startDate, "2026-12-14");
  assert.equal(period.endDate, "2026-12-21");
  assert.equal(period.startIso, "2026-12-14T00:00:00+07:00");
  assert.equal(period.endIso, "2026-12-21T00:00:00+07:00");
  assert.equal(period.label, "14–20 Des 2026");
});

check("periode rekap mingguan lintas tahun", () => {
  const period = resolveRecapPeriod("mingguan", "2027-01-04");
  assert.equal(period.startDate, "2026-12-28");
  assert.equal(period.endDate, "2027-01-04");
  assert.equal(period.label, "28 Des 2026 – 3 Jan 2027");
});

check("periode rekap bulanan: bulan kalender sebelumnya", () => {
  const desember = resolveRecapPeriod("bulanan", "2027-01-01");
  assert.equal(desember.startDate, "2026-12-01");
  assert.equal(desember.endDate, "2027-01-01");
  assert.equal(desember.startIso, "2026-12-01T00:00:00+07:00");
  assert.equal(desember.endIso, "2027-01-01T00:00:00+07:00");
  assert.equal(desember.label, "Desember 2026");

  const februari = resolveRecapPeriod("bulanan", "2026-03-15");
  assert.equal(februari.startDate, "2026-02-01");
  assert.equal(februari.endDate, "2026-03-01");
  assert.equal(februari.label, "Februari 2026");
});

check("payload rekap: judul, nada, field, footer, url", () => {
  const period = resolveRecapPeriod("mingguan", "2026-12-21");
  const payload = buildRecapPayload({
    period,
    siteUrl: "https://jigokubara-gumi.vercel.app/",
    stats: {
      newMembers: 3,
      approvedOrders: 5,
      verifiedDeposits: 12,
      depositValueText: "$KK1.250.000",
      approvedCrafting: 2,
      approvedBusiness: 1,
      paidPayrolls: 4,
      payrollTotalText: "$KK850.000",
      treasuryPutihText: "$KK9.000.000",
      treasuryMerahText: "$KK2.500.000",
    },
  });
  const embed = buildEventEmbed(payload, NOW);
  assert.equal(embed.title, "Rekap Mingguan");
  assert.equal(embed.color, 0x60a5fa);
  assert.equal(embed.description, "Aktivitas organisasi 14–20 Des 2026 (WIB).");
  assert.equal(embed.footer.text, "Jigokubara-Gumi · Rekap");
  assert.equal(embed.url, "https://jigokubara-gumi.vercel.app/dashboard");
  assert.deepEqual(
    embed.fields.map((field) => field.name),
    [
      "Anggota baru",
      "Withdraw",
      "Setoran",
      "Crafting",
      "Bisnis",
      "Pendapatan",
      "Saldo brankas",
    ]
  );
  assert.equal(embed.fields[0].value, "3 anggota");
  assert.equal(embed.fields[1].value, "5 disetujui/selesai");
  assert.equal(embed.fields[2].value, "12 diverifikasi · $KK1.250.000");
  assert.equal(embed.fields[4].value, "1 disetujui");
  assert.equal(embed.fields[5].value, "4 dibayar · $KK850.000");
  assert.equal(
    embed.fields[6].value,
    "Uang Putih $KK9.000.000\nUang Merah $KK2.500.000"
  );

  const bulanan = buildRecapPayload({
    period: resolveRecapPeriod("bulanan", "2027-01-01"),
    siteUrl: "https://jigokubara-gumi.vercel.app",
    stats: {
      newMembers: 0,
      approvedOrders: 0,
      verifiedDeposits: 0,
      depositValueText: "$KK0",
      approvedCrafting: 0,
      approvedBusiness: 0,
      paidPayrolls: 0,
      payrollTotalText: "$KK0",
      treasuryPutihText: "$KK0",
      treasuryMerahText: "$KK0",
    },
  });
  assert.equal(bulanan.title, "Rekap Bulanan");
  assert.equal(bulanan.tone, "gold");
  assert.equal(bulanan.description, "Aktivitas organisasi Desember 2026 (WIB).");
});

check("rekap tidak me-mention role walau ID tersedia", () => {
  const payload = buildRecapPayload({
    period: resolveRecapPeriod("mingguan", "2026-12-21"),
    siteUrl: "https://jigokubara-gumi.vercel.app",
    stats: {
      newMembers: 0,
      approvedOrders: 0,
      verifiedDeposits: 0,
      depositValueText: "$KK0",
      approvedCrafting: 0,
      approvedBusiness: 0,
      paidPayrolls: 0,
      payrollTotalText: "$KK0",
      treasuryPutihText: "$KK0",
      treasuryMerahText: "$KK0",
    },
  });
  const body = buildEventWebhookBody(payload, {
    mentionRoleId: "123456789012345678",
    now: NOW,
  });
  assert.equal("content" in body, false);
  assert.equal(body.embeds[0].fields[0].value, "0 anggota");
});

console.log(`\nDISCORD LULUS — ${checks} pemeriksaan`);
