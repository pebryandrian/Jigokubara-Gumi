import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";

interface ZodIssueLike {
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

interface ZodLike {
  safeParse: (data: unknown) => {
    success: boolean;
    data?: unknown;
    error?: { issues: ReadonlyArray<ZodIssueLike> };
  };
}

/**
 * Resolver react-hook-form yang baru memuat schema zod saat validasi pertama.
 *
 * Zod berukuran cukup besar (~49 KB gzip). Formulir masuk, daftar, dan lupa
 * sandi tidak perlu mengunduhnya saat halaman dibuka; validasi baru berjalan
 * ketika pengguna mengirim formulir atau meninggalkan kolom setelah percobaan
 * pertama. Setelah dimuat sekali, modul schema tetap di cache peramban.
 */
export function lazyZodResolver<TValues extends FieldValues>(
  load: () => Promise<ZodLike>
): Resolver<TValues> {
  return async (values) => {
    const schema = await load();
    const result = schema.safeParse(values);

    if (result.success) {
      return { values: (result.data ?? values) as TValues, errors: {} };
    }

    const errors: Record<string, { type: string; message: string }> = {};

    for (const issue of result.error?.issues ?? []) {
      const key = issue.path[0];
      if (typeof key !== "string" || key in errors) continue;
      errors[key] = { type: "validation", message: issue.message };
    }

    return { values: {}, errors: errors as FieldErrors<TValues> };
  };
}
