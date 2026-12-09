import Link from "next/link";
import { Compass } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 px-5 py-12 text-center">
      <Logo href={null} size={64} />
      <div className="surface-panel max-w-md space-y-4 rounded-xl px-6 py-8">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full border border-gold/25 bg-gold/5">
          <Compass className="size-7 text-gold" />
        </span>
        <p className="font-heading text-[10px] tracking-[0.32em] text-gold uppercase">
          404
        </p>
        <h1 className="text-xl font-semibold">Halaman tidak ditemukan</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Alamat yang kamu buka tidak tersedia atau sudah dipindahkan. Kembali
          ke dashboard untuk melanjutkan.
        </p>
        <Button asChild className="w-full bg-gold text-[#0B0614] hover:bg-[#c5a133]">
          <Link href="/dashboard">Kembali ke dashboard</Link>
        </Button>
      </div>
    </main>
  );
}