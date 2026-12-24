export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_PROOF_TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Pesan galat bila berkas bukti tidak memenuhi ketentuan, atau null bila valid. */
export function validateProofFile(file: File): string | null {
  if (!ACCEPTED_PROOF_TYPES.includes(file.type)) {
    return "Bukti harus berupa gambar PNG, JPG, atau WEBP.";
  }
  if (file.size > MAX_PROOF_BYTES) {
    return "Ukuran bukti maksimal 5 MB.";
  }
  return null;
}

/** Mengunggah bukti gambar ke bucket privat `bukti` dan mengembalikan path-nya. */
export async function uploadProofFile(file: File): Promise<string> {
  // Supabase browser client dimuat malas saat unggah benar-benar dilakukan.
  const { createClient } = await import("@/lib/supabase/client");
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Sesi tidak valid. Silakan masuk ulang.");

  const extension =
    file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ||
    "jpg";
  const path = `${user.id}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 10)}.${extension}`;

  const { error: uploadError } = await supabase.storage
    .from("bukti")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (uploadError) {
    throw new Error(
      "Bukti gagal diunggah. Coba lagi, atau kirim tanpa bukti bila masih bermasalah."
    );
  }

  return path;
}
