"use client";

import { useState, useTransition } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { changeMyPasswordAction } from "@/app/(dashboard)/profil/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (currentPassword.length === 0) {
      setError("Kata sandi saat ini wajib diisi.");
      return;
    }
    if (password.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    startTransition(async () => {
      const result = await changeMyPasswordAction({
        current_password: currentPassword,
        password,
        confirm_password: confirmPassword,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Kata sandi diperbarui.");
      setCurrentPassword("");
      setPassword("");
      setConfirmPassword("");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="profile-current-password">Kata sandi saat ini</Label>
        <Input
          id="profile-current-password"
          type="password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          autoComplete="current-password"
          maxLength={72}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="profile-new-password">Kata sandi baru</Label>
        <Input
          id="profile-new-password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          maxLength={72}
        />
        <p className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="profile-confirm-password">Ulangi kata sandi baru</Label>
        <Input
          id="profile-confirm-password"
          type="password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          autoComplete="new-password"
          maxLength={72}
        />
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Button
        type="submit"
        variant="outline"
        disabled={
          isPending ||
          currentPassword.length === 0 ||
          password.length === 0 ||
          confirmPassword.length === 0
        }
        className="h-9 gap-1.5"
      >
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <KeyRound className="size-4 text-gold" />
        )}
        Ganti kata sandi
      </Button>
    </form>
  );
}
