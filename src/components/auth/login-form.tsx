"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MessageCircle } from "lucide-react";
import { loginAction } from "@/app/(auth)/actions";
import { loginSchema, type LoginInput } from "@/lib/validations";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { GoldDivider } from "@/components/layout/gold-divider";

interface LoginFormProps {
  discordEnabled: boolean;
  configError?: string;
  successMessage?: string;
  /** Halaman internal yang dituju sebelum diarahkan ke masuk. */
  nextPath?: string | null;
}

export function LoginForm({
  discordEnabled,
  configError,
  successMessage,
  nextPath,
}: LoginFormProps) {
  const [serverError, setServerError] = useState<string | null>(configError ?? null);
  const [discordError, setDiscordError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [discordPending, setDiscordPending] = useState(false);

  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  function onSubmit(values: LoginInput) {
    setServerError(null);
    startTransition(async () => {
      const result = await loginAction(values, nextPath);
      if (result?.error) {
        setServerError(result.error);
      }
    });
  }

  async function handleDiscordLogin() {
    setDiscordError(null);
    setDiscordPending(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "discord",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=/pending`,
        },
      });

      if (error) {
        setDiscordError(
          "Login Discord tidak tersedia. Pastikan provider sudah diaktifkan di Supabase."
        );
        setDiscordPending(false);
      }
    } catch {
      setDiscordError("Login Discord gagal dimulai. Coba lagi.");
      setDiscordPending(false);
    }
  }

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-2 px-6 pt-2 sm:px-8">
        <p className="font-heading text-[11px] tracking-[0.34em] text-gold uppercase">
          Gerbang Organisasi
        </p>
        <h1 className="text-2xl font-semibold">Masuk ke Jigokubara-Gumi</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Gunakan akun yang telah disetujui Oyabun. Akses hanya diberikan kepada
          anggota aktif.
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

        {successMessage ? (
          <div
            role="status"
            className="mb-4 flex items-start gap-2 rounded-md border border-status-approved/35 bg-status-approved/10 px-3 py-2.5 text-xs leading-relaxed text-status-approved"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        ) : null}

        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      autoComplete="email"
                      placeholder="nama@email.com"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-2">
                    <FormLabel>Kata Sandi</FormLabel>
                    <Link
                      href="/lupa-sandi"
                      className="text-xs font-medium text-gold/90 underline-offset-4 transition-colors hover:text-gold hover:underline"
                    >
                      Lupa kata sandi?
                    </Link>
                  </div>
                  <div className="relative">
                    <FormControl>
                      <Input
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        placeholder="Masukkan kata sandi"
                        className="h-10 pr-10"
                        {...field}
                      />
                    </FormControl>
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-1.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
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
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button
              type="submit"
              disabled={isPending}
              className="h-10 w-full bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133] focus-visible:ring-gold/50"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Memeriksa akun…
                </>
              ) : (
                "Masuk"
              )}
            </Button>
          </form>
        </Form>

        {discordEnabled ? (
          <>
            <div className="my-5 flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[11px] tracking-[0.24em] text-muted-foreground uppercase">
                atau
              </span>
              <span className="h-px flex-1 bg-border" />
            </div>

            {discordError ? (
              <p className="mb-3 text-xs text-destructive" role="alert">
                {discordError}
              </p>
            ) : null}

            <Button
              type="button"
              variant="outline"
              onClick={handleDiscordLogin}
              disabled={discordPending}
              className="h-10 w-full border-border/80 bg-secondary/40"
            >
              {discordPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <MessageCircle className="size-4" />
              )}
              Masuk dengan Discord
            </Button>
          </>
        ) : null}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Belum punya akun?{" "}
          <Link
            href="/register"
            className="font-medium text-gold underline-offset-4 hover:underline"
          >
            Daftar sebagai anggota
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}