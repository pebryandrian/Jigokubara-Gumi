"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Kesalahan aplikasi:", error);
  }, [error]);

  return (
    <main className="flex min-h-svh items-center justify-center px-5 py-12">
      <div className="surface-panel w-full max-w-md space-y-5 rounded-xl px-6 py-8 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full border border-destructive/35 bg-destructive/10">
          <TriangleAlert className="size-7 text-destructive" />
        </span>
        <div className="space-y-2">
          <p className="font-heading text-[10px] tracking-[0.32em] text-gold uppercase">
            Gangguan Sistem
          </p>
          <h1 className="text-xl font-semibold">Terjadi kesalahan</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Permintaan tidak dapat diselesaikan. Akses tetap ditolak demi
            keamanan. Coba muat ulang; jika berlanjut, hubungi Oyabun.
          </p>
          {error.digest ? (
            <p className="font-mono text-[10px] text-muted-foreground/70">
              Kode: {error.digest}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            onClick={reset}
            className="w-full bg-gold text-[#0B0614] hover:bg-[#c5a133]"
          >
            <RotateCcw className="size-4" />
            Coba lagi
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link href="/dashboard">Kembali ke dashboard</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}