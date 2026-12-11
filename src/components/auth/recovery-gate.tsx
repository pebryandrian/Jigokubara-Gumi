"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Gerbang halaman atur ulang sandi saat server belum melihat sesi.
 *
 * Tautan pemulihan membawa token di fragmen URL (`#access_token=…`), yang
 * tidak pernah dikirim ke server. Jadi server selalu menganggap pengguna
 * tanpa sesi pada permintaan pertama. Komponen ini menunggu sebentar agar
 * `RecoveryCatcher` sempat menyimpan sesi lalu memuat ulang halaman; bila
 * memang tidak ada token, pengguna diarahkan ke halaman lupa sandi.
 */
export function RecoveryGate() {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    const hasToken = window.location.hash.includes("access_token=");

    if (!hasToken) {
      window.location.replace("/lupa-sandi");
      return;
    }

    // RecoveryCatcher menangani token; bila 6 detik berlalu tanpa hasil,
    // tampilkan jalan keluar agar pengguna tidak terjebak layar kosong.
    const timer = window.setTimeout(() => setStalled(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <Card className="surface-panel border-gold/20">
      <CardContent className="flex flex-col items-center gap-3 px-6 py-10 text-center sm:px-8">
        <Loader2 className="size-5 animate-spin text-gold" />
        <p className="text-sm text-muted-foreground">
          {stalled
            ? "Tautan pemulihan tidak dapat diproses."
            : "Menyiapkan tautan pemulihan…"}
        </p>
        {stalled ? (
          <Link
            href="/lupa-sandi"
            className="text-xs font-medium text-gold underline-offset-4 hover:underline"
          >
            Minta tautan baru
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}
