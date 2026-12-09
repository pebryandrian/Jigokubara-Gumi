import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { logoutAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Akses Ditolak",
};

interface AuthErrorPageProps {
  searchParams: Promise<{ alasan?: string }>;
}

export default async function AuthErrorPage({ searchParams }: AuthErrorPageProps) {
  const params = await searchParams;
  const reason = params.alasan;

  const message =
    reason === "profil"
      ? "Profil akun tidak ditemukan atau tidak dapat dibaca. Akses ditolak demi keamanan."
      : reason === "konfigurasi"
        ? "Konfigurasi server belum lengkap sehingga sesi tidak dapat diverifikasi."
        : "Sesi tidak dapat diverifikasi. Akses ditolak secara aman untuk melindungi organisasi.";

  return (
    <main className="flex min-h-svh items-center justify-center px-5 py-12">
      <Card className="surface-panel w-full max-w-md border-gold/20">
        <CardContent className="space-y-5 px-6 py-8 text-center">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full border border-destructive/35 bg-destructive/10">
            <ShieldAlert className="size-7 text-destructive" />
          </span>
          <div className="space-y-2">
            <p className="font-heading text-[10px] tracking-[0.32em] text-gold uppercase">
              Keamanan Sesi
            </p>
            <h1 className="text-xl font-semibold">Akses ditolak</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {message}
            </p>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Coba masuk ulang. Jika masalah berlanjut, hubungi Oyabun agar profil
            dan izin akun diperiksa.
          </p>
          <div className="flex flex-col gap-2">
            <Button asChild className="w-full bg-gold text-[#0B0614] hover:bg-[#c5a133]">
              <Link href="/login">Kembali ke halaman masuk</Link>
            </Button>
            <form action={logoutAction}>
              <Button type="submit" variant="outline" className="w-full">
                Keluar dari sesi ini
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}