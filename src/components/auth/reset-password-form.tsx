"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { updatePasswordAction } from "@/app/(auth)/actions";
import { newPasswordSchema, type NewPasswordInput } from "@/lib/validations";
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

export function ResetPasswordForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();

  const form = useForm<NewPasswordInput>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirm_password: "" },
  });

  function onSubmit(values: NewPasswordInput) {
    setServerError(null);
    startTransition(async () => {
      const result = await updatePasswordAction(values);
      if (result?.error) {
        setServerError(result.error);
      }
    });
  }

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-2 px-6 pt-2 sm:px-8">
        <p className="font-heading text-[10px] tracking-[0.34em] text-gold uppercase">
          Pemulihan Akun
        </p>
        <h1 className="text-2xl font-semibold">Atur kata sandi baru</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Gunakan minimal 8 karakter. Setelah tersimpan, kamu akan diminta masuk
          ulang.
        </p>
      </CardHeader>

      <CardContent className="px-6 pb-6 sm:px-8">
        <GoldDivider className="mb-5" />

        {serverError ? (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs leading-relaxed text-destructive"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{serverError}</span>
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
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Kata sandi baru</FormLabel>
                  <div className="relative">
                    <FormControl>
                      <Input
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        placeholder="Minimal 8 karakter"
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

            <FormField
              control={form.control}
              name="confirm_password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Ulangi kata sandi baru</FormLabel>
                  <FormControl>
                    <Input
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Ketik ulang kata sandi"
                      className="h-10"
                      {...field}
                    />
                  </FormControl>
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
                  Menyimpan…
                </>
              ) : (
                "Simpan kata sandi"
              )}
            </Button>
          </form>
        </Form>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Tautan kedaluwarsa?{" "}
          <Link
            href="/lupa-sandi"
            className="font-medium text-gold underline-offset-4 hover:underline"
          >
            Minta tautan baru
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
