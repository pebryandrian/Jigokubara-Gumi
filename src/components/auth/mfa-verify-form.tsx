"use client";

import { useState, useTransition } from "react";
import { AlertCircle, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { logoutAction } from "@/app/(auth)/actions";
import { verifyMfaCodeAction } from "@/app/(auth)/verifikasi-2fa/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { GoldDivider } from "@/components/layout/gold-divider";

interface MfaVerifyFormProps {
  nextPath: string;
  email: string | null;
}

export function MfaVerifyForm({ nextPath, email }: MfaVerifyFormProps) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!/^\d{6}$/.test(code)) {
      setError("Masukkan 6 digit kode verifikasi.");
      return;
    }

    startTransition(async () => {
      const result = await verifyMfaCodeAction({ code, next: nextPath });
      if (result.error) {
        setError(result.error);
        return;
      }
      // Muat ulang penuh agar cookie sesi aal2 ikut terkirim ke proxy.
      window.location.assign(result.next ?? nextPath);
    });
  }

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-2 px-6 pt-2 sm:px-8">
        <p className="font-heading text-[11px] tracking-[0.34em] text-gold uppercase">
          Verifikasi Dua Langkah
        </p>
        <h1 className="text-2xl font-semibold">Masukkan kode autentikator</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Akun {email ? <span className="font-medium text-foreground">{email}</span> : "ini"}{" "}
          dilindungi 2FA. Buka aplikasi autentikator dan masukkan 6 digit kode
          untuk melanjutkan.
        </p>
      </CardHeader>

      <CardContent className="px-6 pb-6 sm:px-8">
        <GoldDivider className="mb-5" />

        {error ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs leading-relaxed text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-2">
            <label
              htmlFor="mfa-code"
              className="text-xs font-medium text-muted-foreground"
            >
              Kode 6 digit
            </label>
            <div className="relative">
              <ShieldCheck className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-gold/80" />
              <input
                id="mfa-code"
                name="code"
                value={code}
                onChange={(event) => {
                  setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
                  if (error) setError(null);
                }}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                autoFocus
                maxLength={6}
                placeholder="000000"
                aria-invalid={Boolean(error)}
                className="h-12 w-full rounded-lg border border-border/80 bg-background/50 pr-3 pl-11 text-center font-mono text-2xl tracking-[0.45em] text-foreground transition-colors outline-none placeholder:text-muted-foreground/40 focus-visible:border-gold/60 focus-visible:ring-3 focus-visible:ring-gold/20 aria-invalid:border-destructive/60"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={isPending || code.length !== 6}
            className="h-10 w-full bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133] focus-visible:ring-gold/50"
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Memeriksa kode…
              </>
            ) : (
              "Verifikasi"
            )}
          </Button>
        </form>

        <form action={logoutAction} className="mt-3">
          <Button
            type="submit"
            variant="ghost"
            className="h-9 w-full text-xs text-muted-foreground hover:text-foreground"
          >
            <LogOut className="size-3.5" />
            Keluar dan masuk ulang
          </Button>
        </form>

        <p className="mt-4 text-center text-xs leading-relaxed text-muted-foreground">
          Kode berganti setiap 30 detik. Bila ponsel autentikator hilang,
          hubungi pengelola sistem untuk mengatur ulang 2FA.
        </p>
      </CardContent>
    </Card>
  );
}
