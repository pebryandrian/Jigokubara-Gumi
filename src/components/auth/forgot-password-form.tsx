"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { requestPasswordResetAction } from "@/app/(auth)/actions";
import {
  passwordResetRequestSchema,
  type PasswordResetRequestInput,
} from "@/lib/validations";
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

export function ForgotPasswordForm() {
  const [serverError, setServerError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const form = useForm<PasswordResetRequestInput>({
    resolver: zodResolver(passwordResetRequestSchema),
    defaultValues: { email: "" },
  });

  function onSubmit(values: PasswordResetRequestInput) {
    setServerError(null);
    setSentMessage(null);
    startTransition(async () => {
      const result = await requestPasswordResetAction(values);
      if (result?.error) {
        setServerError(result.error);
        return;
      }
      setSentMessage(result?.message ?? "Tautan atur ulang sudah dikirim.");
      form.reset();
    });
  }

  return (
    <Card className="surface-panel border-gold/20">
      <CardHeader className="space-y-2 px-6 pt-2 sm:px-8">
        <p className="font-heading text-[10px] tracking-[0.34em] text-gold uppercase">
          Pemulihan Akun
        </p>
        <h1 className="text-2xl font-semibold">Lupa kata sandi</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Masukkan email akunmu. Kami kirim tautan untuk membuat kata sandi
          baru.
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

        {sentMessage ? (
          <div
            role="status"
            className="mb-4 flex items-start gap-2 rounded-md border border-status-approved/35 bg-status-approved/10 px-3 py-2.5 text-xs leading-relaxed text-status-approved"
          >
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            <span>{sentMessage}</span>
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

            <Button
              type="submit"
              disabled={isPending}
              className="h-10 w-full bg-gold font-semibold text-[#0B0614] hover:bg-[#c5a133] focus-visible:ring-gold/50"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Mengirim…
                </>
              ) : (
                "Kirim tautan"
              )}
            </Button>
          </form>
        </Form>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Sudah ingat?{" "}
          <Link
            href="/login"
            className="font-medium text-gold underline-offset-4 hover:underline"
          >
            Kembali ke halaman masuk
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
