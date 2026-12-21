"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";

export type NotificationActionResult = {
  ok?: boolean;
  error?: string;
  message?: string;
};

export async function markNotificationsSeenAction(): Promise<NotificationActionResult> {
  const current = await getCurrentUserWithPermissions();

  if (!current) {
    return { error: "Sesi tidak valid. Silakan masuk ulang." };
  }
  if (current.profile.status !== "active") {
    return { error: "Akun belum aktif." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notifications_seen");

  if (error) {
    const normalized = error.message.toLowerCase();
    if (
      normalized.includes("could not find the function") ||
      normalized.includes("does not exist")
    ) {
      return {
        error:
          "Fitur pemberitahuan belum tersedia di database. Jalankan supabase/apply_all.sql di SQL Editor, lalu coba lagi.",
      };
    }
    console.error("RPC tandai pemberitahuan gagal:", error.message);
    return { error: "Pemberitahuan gagal ditandai. Coba lagi." };
  }

  revalidatePath("/ringkasan");
  revalidatePath("/dashboard");
  return { ok: true, message: "Pemberitahuan ditandai sudah dibaca." };
}
