import { expect, test } from "@playwright/test";

/**
 * Alur login/logout dengan Supabase tiruan. Hanya berjalan bila aplikasi
 * dibangun memakai URL Supabase tiruan (E2E_MOCK_SUPABASE=1); lihat
 * playwright.config.ts dan .github/workflows/ci.yml.
 *
 * Konstanta ini harus sama dengan e2e/mock-supabase.mjs.
 */
const EMAIL = "e2e.waka@jigokubara.test";
const PASSWORD = "E2e-Waka-Password-2026";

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
});
