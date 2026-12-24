"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { registerAction } from "@/app/(auth)/actions";
import { lazyZodResolver } from "@/lib/lazy-zod";
import type { RegisterInput } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Form, FormField } from "@/components/ui/form";
import { FloatingField } from "@/components/auth/floating-field";
import { GoldDivider } from "@/components/layout/gold-divider";

export function RegisterForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();

  const form = useForm<RegisterInput>({
    resolver: lazyZodResolver<RegisterInput>(() =>
      import("@/lib/validations").then((m) => m.registerSchema)
    ),
    defaultValues: {
      ic_name: "",
      username: "",
      email: "",
      password: "",
      confirm_password: "",
    },
  });

  function onSubmit(values: RegisterInput) {
    setServerError(null);
    startTransition(async () => {
      const result = await registerAction(values);
      if (result?.error) {
        setServerError(result.error);
      }
      if (result?.success && result.message) {
        setSuccessMessage(result.message);
        form.reset();
      }
    });
  }

  if (successMessage) {
    return (
      <Card className="surface-panel border-gold/20">
        <CardContent className="space-y-5 px-6 py-8 text-center sm:px-8">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full border border-status-approved/35 bg-status-approved/10">
            <CheckCircle2 className="size-7 text-status-approved" />
          </span>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold">Pendaftaran diterima</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {successMessage}
            </p>
          </div>
          <GoldDivider />
          <Button asChild className="w-full bg-gold text-[#0B0614] hover:bg-[#c5a133]">
            <Link href="/login">Kembali ke halaman masuk</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-2 px-6 pt-2 sm:px-8">
        <p className="font-heading text-[11px] tracking-[0.34em] text-gold uppercase">
          Pendaftaran Anggota
        </p>
        <h1 className="text-2xl font-semibold">Ajukan akses organisasi</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Isi data dengan benar. Pendaftaran akan berstatus{" "}
          <span className="font-medium text-status-pending">Menunggu</span>{" "}
          hingga disetujui Oyabun.
        </p>
      </CardHeader>

      <CardContent className="px-6 pb-6 sm:px-8">
        <GoldDivider className="mb-5" />

        {serverError ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs leading-relaxed text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{serverError}</span>
          </div>
        ) : null}

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="ic_name"
                render={({ field }) => (
                  <FloatingField
                    label="Nama IC"
                    autoComplete="name"
                    {...field}
                  />
                )}
              />

              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FloatingField
                    label="Username"
                    autoComplete="username"
                    description="Huruf, angka, titik, garis bawah."
                    {...field}
                  />
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FloatingField
                  label="Email"
                  type="email"
                  autoComplete="email"
                  {...field}
                />
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FloatingField
                  label="Kata Sandi"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      aria-label={
                        showPassword
                          ? "Sembunyikan kata sandi"
                          : "Tampilkan kata sandi"
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </button>
                  }
                  {...field}
                />
              )}
            />

            <FormField
              control={form.control}
              name="confirm_password"
              render={({ field }) => (
                <FloatingField
                  label="Konfirmasi Kata Sandi"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  {...field}
                />
              )}
            />

            <div className="flex items-start gap-2 rounded-md border border-gold/15 bg-gold/5 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-gold/80" />
              <span>
                Dengan mendaftar, kamu menyetujui bahwa seluruh data aktivitas
                organisasi dicatat dan dapat diaudit oleh Oyabun.
              </span>
            </div>

            <Button
              type="submit"
              disabled={isPending}
              className="h-10 w-full bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133]"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Mengirim pendaftaran…
                </>
              ) : (
                "Daftar sebagai anggota"
              )}
            </Button>
          </form>
        </Form>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Sudah punya akun?{" "}
          <Link
            href="/login"
            className="font-medium text-gold underline-offset-4 hover:underline"
          >
            Masuk
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}