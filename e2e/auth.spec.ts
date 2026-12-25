import { expect, test, type Page } from "@playwright/test";

/**
 * Alur login, profil, dan dialog payroll dengan Supabase tiruan. Hanya
 * berjalan bila aplikasi dibangun memakai URL Supabase tiruan
 * (E2E_MOCK_SUPABASE=1); lihat playwright.config.ts dan CI.
 *
 * Konstanta ini harus sama dengan e2e/mock-supabase.mjs.
 */
const EMAIL = "e2e.waka@jigokubara.test";
const PASSWORD = "E2e-Waka-Password-2026";

async function signIn(page: Page, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.locator('input[name="email"]').fill(EMAIL);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL(`**${next}`);
}

test.describe("login dan profil dengan Supabase tiruan", () => {
  test.skip(
    process.env.E2E_MOCK_SUPABASE !== "1",
    "Butuh build E2E dengan NEXT_PUBLIC_SUPABASE_URL menunjuk ke Supabase tiruan."
  );

  test("sandi salah ditolak, sandi benar masuk ke tujuan, lalu keluar", async ({
    page,
  }) => {
    await page.goto("/login?next=%2Fprofil");
    await expect(
      page.getByRole("heading", { level: 1, name: "Masuk ke Jigokubara-Gumi" })
    ).toBeVisible();

    const email = page.locator('input[name="email"]');
    const password = page.locator('input[name="password"]');
    const submit = page.getByRole("button", { name: "Masuk", exact: true });

    await email.fill(EMAIL);
    await password.fill("sandi-yang-salah");
    await submit.click();

    await expect(
      page.locator('[role="alert"]', {
        hasText: "Email atau kata sandi salah.",
      })
    ).toBeVisible();
    await expect(page).toHaveURL(/\/login\?next=%2Fprofil$/);

    await password.fill(PASSWORD);
    await submit.click();
    await page.waitForURL("**/profil");

    await expect(
      page.getByRole("heading", { level: 1, name: "Profil Saya" })
    ).toBeVisible();
    await expect(page.getByText("E2E Waka").first()).toBeVisible();
    await expect(page.getByText("@e2ewaka").first()).toBeVisible();
    await expect(page.getByText(EMAIL)).toBeVisible();
    await expect(page.getByText("Waka").first()).toBeVisible();
    await expect(
      page.getByText("Nama IC dan username terkunci agar anggota mudah dikenali.")
    ).toBeVisible();
    await expect(page.getByText("Profil Saya").first()).toBeVisible();

    // Halaman internal tetap bisa dibuka selama sesi aktif.
    await page.goto("/profil");
    await expect(page).toHaveURL(/\/profil$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Profil Saya" })
    ).toBeVisible();

    // Keluar menghapus sesi dan mengembalikan ke halaman masuk.
    await page.getByRole("button", { name: "Keluar", exact: true }).click();
    await page.waitForURL(/\/login$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Masuk ke Jigokubara-Gumi" })
    ).toBeVisible();

    // Setelah keluar, rute internal kembali dijaga.
    await page.goto("/profil");
    await page.waitForURL(/\/login\?next=/);
    expect(new URL(page.url()).searchParams.get("next")).toBe("/profil");
  });

  test("dialog payroll menampilkan potongan hutang dan bisa dilepas", async ({
    page,
  }) => {
    await signIn(page, "/payroll");
    await expect(
      page.getByRole("heading", { level: 1, name: "Pendapatan" })
    ).toBeVisible();
    await expect(page.getByText("Anggota Uji").first()).toBeVisible();
    await expect(page.getByText("Hutang withdraw").first()).toBeVisible();

    // Tombol Bayar milik akun sendiri mati; yang aktif milik Anggota Uji.
    await page.locator('button:not([disabled])', { hasText: "Bayar" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Bayar pendapatan" })
    ).toBeVisible();
    await expect(dialog.getByText("Hutang withdraw (1 order)")).toBeVisible();
    await expect(dialog.getByText("Potongan hutang", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Dibayar bersih", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Sisa hutang setelah potong", { exact: true })
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Bayar & potong hutang" })
    ).toBeVisible();

    const toggle = dialog.getByRole("checkbox");
    await expect(toggle).toBeChecked();
    await toggle.uncheck();

    await expect(
      dialog.getByRole("button", { name: "Tandai dibayar" })
    ).toBeVisible();
    await expect(
      dialog.getByText("Sisa hutang setelah potong", { exact: true })
    ).toHaveCount(0);
  });
});
