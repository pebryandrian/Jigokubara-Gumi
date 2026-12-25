/**
 * Server Supabase tiruan untuk E2E Playwright.
 *
 * Hanya melayani alur yang diuji: login/logout akun Waka aktif dan pembacaan
 * profil di halaman /profil. Tidak ada database, tidak ada penulisan, dan
 * tidak pernah menghubungi Supabase live. Data uji ini sengaja statis.
 */
import http from "node:http";

const PORT = Number(process.env.E2E_MOCK_PORT ?? 54321);

/** Harus sama dengan konstanta di e2e/auth.spec.ts. */
const USER_EMAIL = "e2e.waka@jigokubara.test";
const USER_PASSWORD = "E2e-Waka-Password-2026";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const RANK_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const CREATED_AT = "2026-01-01T00:00:00.000Z";

const PROFILE = {
  id: USER_ID,
  ic_name: "E2E Waka",
  username: "e2ewaka",
  discord_id: null,
  status: "active",
  rank_id: RANK_ID,
  rejection_reason: null,
  approved_by: null,
  approved_at: CREATED_AT,
  created_at: CREATED_AT,
  updated_at: CREATED_AT,
  notifications_seen_at: null,
  rank: {
    id: RANK_ID,
    name: "Waka",
    rank_permissions: [
      {
        permissions: { code: "payroll.pay" },
      },
    ],
  },
};

const OTHER_ID = "44444444-4444-4444-8444-444444444444";

const EARNINGS_ROWS = [
  {
    user_id: OTHER_ID,
    ic_name: "Anggota Uji",
    username: "anggotauji",
    unpaid_amount: 300000,
    unpaid_putih: 300000,
    unpaid_kotor: 0,
    unpaid_count: 1,
    paid_amount: 0,
    pending_count: 0,
    debt_putih: 400000,
    debt_kotor: 0,
    debt_count: 1,
  },
  {
    user_id: USER_ID,
    ic_name: PROFILE.ic_name,
    username: PROFILE.username,
    unpaid_amount: 0,
    unpaid_putih: 0,
    unpaid_kotor: 0,
    unpaid_count: 0,
    paid_amount: 0,
    pending_count: 0,
    debt_putih: 0,
    debt_kotor: 0,
    debt_count: 0,
  },
];

function base64Url(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function makeUser() {
  const now = new Date().toISOString();

  return {
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: USER_EMAIL,
    email_confirmed_at: CREATED_AT,
    phone: "",
    confirmed_at: CREATED_AT,
    last_sign_in_at: now,
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: { ic_name: PROFILE.ic_name, username: PROFILE.username },
    identities: [
      {
        identity_id: USER_ID,
        id: USER_ID,
        user_id: USER_ID,
        identity_data: {
          email: USER_EMAIL,
          email_verified: true,
          phone_verified: false,
          sub: USER_ID,
        },
        provider: "email",
        last_sign_in_at: now,
        created_at: CREATED_AT,
        updated_at: now,
        email: USER_EMAIL,
      },
    ],
    created_at: CREATED_AT,
    updated_at: now,
    is_anonymous: false,
    factors: [],
  };
}

function makeSession() {
  const now = Math.floor(Date.now() / 1000);
  const user = makeUser();
  const accessToken = [
    base64Url({ alg: "HS256", typ: "JWT" }),
    base64Url({
      aud: "authenticated",
      exp: now + 3600,
      iat: now,
      iss: `http://127.0.0.1:${PORT}/auth/v1`,
      sub: USER_ID,
      email: USER_EMAIL,
      role: "authenticated",
      aal: "aal1",
      amr: [{ method: "password", timestamp: now }],
      session_id: SESSION_ID,
      app_metadata: user.app_metadata,
      user_metadata: user.user_metadata,
    }),
    "c2lnbmF0dXJl",
  ].join(".");

  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: "e2e-refresh-token",
    user,
  };
}

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, accept",
    "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
    ...extraHeaders,
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

function profilesResponse(url) {
  const select = url.searchParams.get("select") ?? "";

  if (select.includes("rank:ranks")) {
    return [PROFILE];
  }
  if (select.includes("notifications_seen_at")) {
    return [{ notifications_seen_at: null }];
  }
  if (select.includes("status")) {
    return [{ status: PROFILE.status }];
  }

  return [PROFILE];
}

async function handleAuth(req, res, url) {
  const path = url.pathname;

  if (path === "/auth/v1/token" && req.method === "POST") {
    const body = await readJson(req);

    if (url.searchParams.get("grant_type") === "refresh_token") {
      sendJson(res, 200, makeSession());
      return;
    }

    if (
      body.email === USER_EMAIL &&
      body.password === USER_PASSWORD
    ) {
      sendJson(res, 200, makeSession());
      return;
    }

    sendJson(res, 400, {
      error: "invalid_grant",
      error_description: "Invalid login credentials",
      msg: "Invalid login credentials",
    });
    return;
  }

  if (path === "/auth/v1/user" && req.method === "GET") {
    const authorization = req.headers.authorization ?? "";

    if (!authorization.startsWith("Bearer ")) {
      sendJson(res, 401, { message: "invalid claim: missing sub claim" });
      return;
    }

    sendJson(res, 200, makeUser());
    return;
  }

  if (
    path === "/auth/v1/logout" &&
    (req.method === "POST" || req.method === "DELETE")
  ) {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
    });
    res.end();
    return;
  }

  sendJson(res, 404, { message: `Mock auth tidak mengenali ${req.method} ${path}` });
}

function handleRest(req, res, url) {
  const table = url.pathname.replace(/^\/rest\/v1\//, "");

  if (req.method === "HEAD") {
    res.writeHead(200, {
      "Content-Range": "*/0",
      "Access-Control-Allow-Origin": "*",
    });
    res.end();
    return;
  }

  if (table === "profiles") {
    sendJson(res, 200, profilesResponse(url));
    return;
  }

  if (table === "earnings_overview") {
    const userFilter = url.searchParams.get("user_id") ?? "";

    if (userFilter.startsWith("eq.")) {
      const userId = userFilter.slice(3);
      sendJson(
        res,
        200,
        EARNINGS_ROWS.filter((row) => row.user_id === userId)
      );
      return;
    }

    sendJson(res, 200, EARNINGS_ROWS);
    return;
  }

  // Tabel lain belum dibutuhkan alur E2E; jawab kosong agar tidak ada error.
  sendJson(res, 200, []);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "OPTIONS") {
    req.resume();
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, accept",
      "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
    });
    res.end();
    return;
  }

  if (url.pathname === "/health" && req.method === "GET") {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (url.pathname.startsWith("/auth/v1/")) {
    await handleAuth(req, res, url);
    return;
  }

  if (url.pathname.startsWith("/rest/v1/")) {
    handleRest(req, res, url);
    return;
  }

  sendJson(res, 404, { message: "Tidak ditemukan" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Supabase tiruan E2E mendengarkan di http://127.0.0.1:${PORT}`);
});
