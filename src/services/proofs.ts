import "server-only";

import { createClient } from "@/lib/supabase/server";

export const PROOF_BUCKET = "bukti";

/**
 * Membuat signed URL untuk screenshot bukti deposit/withdraw.
 * Bucket bersifat privat, jadi tautan hanya berlaku sementara.
 * Bila bucket belum dibuat (mis. lingkungan pengembangan tanpa
 * Storage), hasilnya kosong dan antarmuka menampilkan teks biasa.
 */
export async function getProofUrls(
  paths: (string | null | undefined)[]
): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter(Boolean) as string[])];
  if (unique.length === 0) return new Map();

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from(PROOF_BUCKET)
    .createSignedUrls(unique, 60 * 60);

  if (error || !data) return new Map();

  const entries: [string, string][] = [];
  for (const row of data) {
    if (row.path && row.signedUrl) {
      entries.push([row.path, row.signedUrl]);
    }
  }

  return new Map(entries);
}
