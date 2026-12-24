import { expect, test, type Page } from "@playwright/test";

/**
 * E2E smoke tanpa database: halaman publik, validasi formulir, penjaga rute
 * internal, API ekspor tanpa sesi, dan aset PWA. Aman dijalankan kapan saja
 * karena tidak ada sesi login dan tidak ada permintaan ke Supabase.
 */

function listenForPageErrors(page: Page) {
  const errors: string[] = [];

  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });

  return errors;
}

test.describe("halaman publik", () => {
  test("beranda tampil dengan identitas dan tautan utama", async ({ page }) => {
    const errors = listenForPageErrors(page);

    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    await expect(page).toHaveTitle(/Jigokubara-Gumi/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Jigokubara-Gumi." })
    ).toBeVisible();

    const loginLink = page.getByRole("link", { name: "Masuk", exact: true });
    const registerLink = page.getByRole("link", { name: "Daftar anggota" });
    await expect(loginLink).toHaveAttribute("href", "/login");
    await expect(registerLink).toHaveAttribute("href", "/register");

    const emblem = page.getByAltText("Lambang Jigokubara-Gumi");
    await expect(emblem).toBeVisible();
    await expect
      .poll(() =>
        emblem.evaluate(
          (img) => (img instanceof HTMLImageElement ? img.naturalWidth : 0)
        )
      )
      .toBeGreaterThan(0);

    const robots = page.locator('meta[name="robots"]');
    await expect(robots).toHaveAttribute("content", /noindex/);

    await registerLink.click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Ajukan akses organisasi" })
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("login memvalidasi isian di klien dan tombol sandi berfungsi", async ({
    page,
  }) => {
    const errors = listenForPageErrors(page);

    await page.goto("/login");
    await expect(
      page.getByRole("heading", { level: 1, name: "Masuk ke Jigokubara-Gumi" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText("Email wajib diisi.")).toBeVisible();
    await expect(page.getByText("Kata sandi wajib diisi.")).toBeVisible();

    const email = page.locator('input[name="email"]');
    const password = page.locator('input[name="password"]');

    await email.fill("bukan-email");
    await password.fill("rahasia");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText("Format email tidak valid.")).toBeVisible();

    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Tampilkan kata sandi" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Sembunyikan kata sandi" }).click();
    await expect(password).toHaveAttribute("type", "password");

    await expect(
      page.getByRole("link", { name: "Lupa kata sandi?" })
    ).toHaveAttribute("href", "/lupa-sandi");
    await expect(
      page.getByRole("link", { name: "Daftar sebagai anggota" })
    ).toHaveAttribute("href", "/register");

    expect(errors).toEqual([]);
  });

  test("login menampilkan pesan dari query string", async ({ page }) => {
    await page.goto("/login?error=konfigurasi");
    await expect(
      page.locator('[role="alert"]', {
        hasText: "Konfigurasi Supabase belum lengkap",
      })
    ).toBeVisible();

    await page.goto("/login?pesan=sandi");
    await expect(page.getByRole("status")).toContainText(
      "Kata sandi baru tersimpan"
    );

    await page.goto("/login?error=auth");
    await expect(
      page.locator('[role="alert"]', {
        hasText: "Tautan konfirmasi tidak valid",
      })
    ).toBeVisible();
  });

  test("pendaftaran memvalidasi kolom dan konfirmasi sandi", async ({ page }) => {
    const errors = listenForPageErrors(page);

    await page.goto("/register");
    await expect(
      page.getByRole("heading", { level: 1, name: "Ajukan akses organisasi" })
    ).toBeVisible();

    const submit = page.getByRole("button", {
      name: "Daftar sebagai anggota",
    });
    await submit.click();

    await expect(page.getByText("Nama IC minimal 3 karakter.")).toBeVisible();
    await expect(page.getByText("Username minimal 3 karakter.")).toBeVisible();
    await expect(page.getByText("Email wajib diisi.")).toBeVisible();
    await expect(page.getByText("Kata sandi minimal 8 karakter.")).toBeVisible();

    await page.locator('input[name="ic_name"]').fill("E2E Test");
    await page.locator('input[name="username"]').fill("e2e_user");
    await page.locator('input[name="email"]').fill("e2e@example.test");
    await page.locator('input[name="password"]').fill("sandi-uji-123");
    await page.locator('input[name="confirm_password"]').fill("sandi-uji-456");
    await submit.click();

    await expect(
      page.getByText("Konfirmasi kata sandi tidak cocok.")
    ).toBeVisible();

    await expect(page.getByRole("link", { name: "Masuk" })).toHaveAttribute(
      "href",
      "/login"
    );

    expect(errors).toEqual([]);
  });

  test("lupa sandi memvalidasi email dan punya tautan kembali", async ({
    page,
  }) => {
    await page.goto("/lupa-sandi");
    await expect(
      page.getByRole("heading", { level: 1, name: "Lupa kata sandi" })
    ).toBeVisible();

    await page.locator('input[name="email"]').fill("bukan-email");
    await page.getByRole("button", { name: "Kirim tautan" }).click();
    await expect(page.getByText("Format email tidak valid.")).toBeVisible();

    await expect(
      page.getByRole("link", { name: "Kembali ke halaman masuk" })
    ).toHaveAttribute("href", "/login");
  });

  test("halaman akses ditolak menampilkan alasan yang sesuai", async ({
    page,
  }) => {
    await page.goto("/auth-error?alasan=profil");
    await expect(
      page.getByRole("heading", { level: 1, name: "Akses ditolak" })
    ).toBeVisible();
    await expect(
      page.getByText("Profil akun tidak ditemukan atau tidak dapat dibaca.")
    ).toBeVisible();

    await page.goto("/auth-error?alasan=sesi");
    await expect(
      page.getByText("Sesi tidak dapat diverifikasi.")
    ).toBeVisible();

    await expect(
      page.getByRole("link", { name: "Kembali ke halaman masuk" })
    ).toHaveAttribute("href", "/login");
  });
});

test.describe("penjaga rute internal", () => {
  test("rute internal mengalihkan ke login dan mempertahankan tujuan", async ({
    page,
  }) => {
    await page.goto("/dashboard");
    await page.waitForURL(/\/login\?next=/);
    let url = new URL(page.url());
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe("/dashboard");
    await expect(
      page.getByRole("heading", { level: 1, name: "Masuk ke Jigokubara-Gumi" })
    ).toBeVisible();

    await page.goto("/brankas?kategori=Prepare&q=smg");
    await page.waitForURL(/\/login\?next=/);
    url = new URL(page.url());
    expect(url.searchParams.get("next")).toBe("/brankas?kategori=Prepare&q=smg");

    await page.goto("/verifikasi-2fa?next=%2Fbrankas");
    await page.waitForURL(/\/login\?next=/);
    url = new URL(page.url());
    expect(url.searchParams.get("next")).toBe(
      "/verifikasi-2fa?next=%2Fbrankas"
    );
  });

  test("API ekspor menolak semua dataset tanpa sesi", async ({ request }) => {
    for (const dataset of [
      "transaksi",
      "withdraw",
      "setoran",
      "payroll",
      "stok",
      "audit",
    ]) {
      for (const format of ["csv", "xlsx", "pdf"]) {
        const response = await request.get(
          `/api/export/${dataset}?format=${format}`
        );
        expect(response.status(), `${dataset} ${format}`).toBe(401);
        expect(await response.json()).toEqual({
          error: "Sesi tidak valid. Silakan masuk kembali.",
        });
      }
    }
  });
});

test.describe("aset PWA dan statis", () => {
  test("manifest, service worker, ikon, logo, dan panduan tersedia", async ({
    request,
  }) => {
    const manifestResponse = await request.get("/manifest.webmanifest");
    expect(manifestResponse.status()).toBe(200);
    const manifest = await manifestResponse.json();
    expect(manifest.name).toContain("Jigokubara-Gumi");
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.display).toBe("standalone");
    expect(manifest.lang).toBe("id");
    expect(manifest.icons).toHaveLength(2);

    const swResponse = await request.get("/sw.js");
    expect(swResponse.status()).toBe(200);
    const sw = await swResponse.text();
    expect(sw).toContain('addEventListener("install"');
    expect(sw).toContain('request.mode === "navigate"');

    for (const [path, contentType] of [
      ["/icons/icon-192.png", "image/png"],
      ["/icons/icon-512.png", "image/png"],
      ["/images/jigokubara-logo.webp", "image/webp"],
      ["/docs/panduan-peran.pdf", "application/pdf"],
    ] as const) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()["content-type"], path).toContain(contentType);
      expect((await response.body()).byteLength, path).toBeGreaterThan(1000);
    }
  });

  test("halaman publik tidak melebar di layar ponsel", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    for (const path of ["/", "/login", "/register", "/lupa-sandi"]) {
      await page.goto(path);
      await page.waitForLoadState("domcontentloaded");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `lebar halaman ${path}`).toBeLessThanOrEqual(1);
    }
  });
});
