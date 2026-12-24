"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  Loader2,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import {
  confirmMfaEnrollmentAction,
  disableMfaAction,
  startMfaEnrollmentAction,
} from "@/app/(dashboard)/profil/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface MfaCardProps {
  enabled: boolean;
}

interface EnrollmentState {
  factorId: string;
  qrCode: string;
  secret: string;
}

function digitsOnly(value: string) {
  return value.replace(/\D/g, "").slice(0, 6);
}

/**
 * Supabase mengembalikan QR sebagai `data:image/svg+xml;utf-8,<svg ...>`
 * dengan SVG mentah (spasi & baris baru). Encode ulang agar aman dipakai
 * sebagai atribut `src` gambar di peramban.
 */
function toSafeQrSrc(qrCode: string): string {
  const prefix = "data:image/svg+xml;utf-8,";
  if (qrCode.startsWith(prefix)) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      qrCode.slice(prefix.length)
    )}`;
  }
  return qrCode;
}

export function MfaCard({ enabled }: MfaCardProps) {
  const router = useRouter();
  const [enrollment, setEnrollment] = useState<EnrollmentState | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [disableOpen, setDisableOpen] = useState(false);
  const [disableCode, setDisableCode] = useState("");
  const [disableError, setDisableError] = useState<string | null>(null);

  function resetEnrollment() {
    setEnrollment(null);
    setCode("");
    setError(null);
  }

  function handleStart() {
    setError(null);
    startTransition(async () => {
      const result = await startMfaEnrollmentAction();
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.factorId && result.qrCode && result.secret) {
        setEnrollment({
          factorId: result.factorId,
          qrCode: result.qrCode,
          secret: result.secret,
        });
        setCode("");
      }
    });
  }

  async function handleCopySecret() {
    if (!enrollment) return;
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      toast.success("Kunci rahasia disalin.");
    } catch {
      toast.error("Gagal menyalin. Salin manual dari kotak.");
    }
  }

  function handleConfirm() {
    if (!enrollment) return;
    setError(null);

    if (!/^\d{6}$/.test(code)) {
      setError("Masukkan 6 digit kode verifikasi.");
      return;
    }

    startTransition(async () => {
      const result = await confirmMfaEnrollmentAction({
        factor_id: enrollment.factorId,
        code,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success(result.message ?? "Verifikasi dua langkah aktif.");
      resetEnrollment();
      router.refresh();
    });
  }

  function closeDisableDialog() {
    if (isPending) return;
    setDisableOpen(false);
    setDisableCode("");
    setDisableError(null);
  }

  function handleDisable() {
    setDisableError(null);

    if (!/^\d{6}$/.test(disableCode)) {
      setDisableError("Masukkan 6 digit kode verifikasi.");
      return;
    }

    startTransition(async () => {
      const result = await disableMfaAction({ code: disableCode });
      if (result.error) {
        setDisableError(result.error);
        return;
      }
      toast.success(result.message ?? "Verifikasi dua langkah dinonaktifkan.");
      setDisableOpen(false);
      setDisableCode("");
      setDisableError(null);
      router.refresh();
    });
  }

  return (
    <>
      <Card className="surface-panel border-gold/15">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="size-4 text-gold" />
              Verifikasi dua langkah (2FA)
            </CardTitle>
            <Badge
              variant="outline"
              className={
                enabled
                  ? "border-status-approved/35 bg-status-approved/12 text-status-approved"
                  : "border-border text-muted-foreground"
              }
            >
              {enabled ? "Aktif" : "Belum aktif"}
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {enabled ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Akun Oyabun dilindungi kode 6 digit.
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Saat masuk, kamu diminta kode dari aplikasi autentikator
                  setelah kata sandi.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDisableOpen(true);
                  setDisableCode("");
                  setDisableError(null);
                }}
                className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                Nonaktifkan 2FA
              </Button>
            </div>
          ) : enrollment ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
                <div className="mx-auto w-fit rounded-lg border border-gold/25 bg-white p-2 sm:mx-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={toSafeQrSrc(enrollment.qrCode)}
                    alt="Kode QR verifikasi dua langkah"
                    width={184}
                    height={184}
                    className="size-[184px]"
                  />
                </div>

                <div className="space-y-3">
                  <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
                    <li>
                      Pindai kode QR dengan Google Authenticator, Authy, atau
                      aplikasi TOTP lain.
                    </li>
                    <li>
                      Bila tidak bisa memindai, salin kunci rahasia di bawah ke
                      aplikasi.
                    </li>
                    <li>
                      Masukkan 6 digit kode yang muncul untuk mengaktifkan.
                    </li>
                  </ol>

                  <div className="space-y-1.5">
                    <Label
                      htmlFor={`mfa-secret-${enrollment.factorId}`}
                      className="text-xs"
                    >
                      Kunci rahasia
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id={`mfa-secret-${enrollment.factorId}`}
                        readOnly
                        value={enrollment.secret}
                        onFocus={(event) => event.currentTarget.select()}
                        className="font-mono text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0 gap-1.5"
                        onClick={handleCopySecret}
                      >
                        <Copy className="size-3.5" />
                        Salin
                      </Button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mfa-enroll-code">Kode 6 digit</Label>
                <Input
                  id="mfa-enroll-code"
                  value={code}
                  onChange={(event) => {
                    setCode(digitsOnly(event.target.value));
                    if (error) setError(null);
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  className="max-w-[190px] text-center font-mono text-lg tracking-[0.35em]"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={handleConfirm}
                  disabled={isPending || code.length !== 6}
                  className="bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133]"
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="size-4" />
                  )}
                  Verifikasi &amp; aktifkan
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetEnrollment}
                  disabled={isPending}
                >
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                 Lindungi akun Oyabun dengan kode 6 digit.
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Gunakan Google Authenticator, Authy, atau aplikasi
                  autentikator lain. Setelah aktif, kode diminta setiap kali
                  masuk.
                </p>
              </div>
              <Button
                type="button"
                onClick={handleStart}
                disabled={isPending}
                className="shrink-0 bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133]"
              >
                {isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Smartphone className="size-4" />
                )}
                Aktifkan 2FA
              </Button>
            </div>
          )}

          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Dialog
        open={disableOpen}
        onOpenChange={(open) => {
          if (!open) closeDisableDialog();
          else setDisableOpen(true);
        }}
      >
        <DialogContent className="surface-panel border-gold/20 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nonaktifkan verifikasi dua langkah</DialogTitle>
            <DialogDescription>
              Masukkan kode 6 digit dari aplikasi autentikator untuk mematikan
              2FA. Setelah ini akun hanya dilindungi kata sandi.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="mfa-disable-code">Kode 6 digit</Label>
            <Input
              id="mfa-disable-code"
              value={disableCode}
              onChange={(event) => {
                setDisableCode(digitsOnly(event.target.value));
                if (disableError) setDisableError(null);
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              className="text-center font-mono text-lg tracking-[0.35em]"
            />
          </div>

          {disableError ? (
            <p className="text-xs text-destructive" role="alert">
              {disableError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeDisableDialog}
              disabled={isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDisable}
              disabled={isPending || disableCode.length !== 6}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : null}
              Nonaktifkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
