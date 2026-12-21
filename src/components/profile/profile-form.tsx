"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { updateMyProfileAction } from "@/app/(dashboard)/profil/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface ProfileFormProps {
  initialIcName: string;
  initialUsername: string;
}

export function ProfileForm({
  initialIcName,
  initialUsername,
}: ProfileFormProps) {
  const router = useRouter();
  const [icName, setIcName] = useState(initialIcName);
  const [username, setUsername] = useState(initialUsername);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty =
    icName.trim() !== initialIcName || username.trim().toLowerCase() !== initialUsername;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (icName.trim().length < 3) {
      setError("Nama IC minimal 3 karakter.");
      return;
    }
    if (!/^[a-zA-Z0-9._]{3,24}$/.test(username.trim())) {
      setError(
        "Username hanya boleh berisi huruf, angka, titik, dan garis bawah (3-24 karakter)."
      );
      return;
    }

    startTransition(async () => {
      const result = await updateMyProfileAction({
        ic_name: icName.trim(),
        username: username.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Profil diperbarui.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="profile-ic-name">Nama IC</Label>
        <Input
          id="profile-ic-name"
          value={icName}
          onChange={(event) => setIcName(event.target.value)}
          placeholder="Contoh: Bie Ehrmantraut"
          maxLength={60}
          autoComplete="name"
        />
        <p className="text-xs text-muted-foreground">
          Nama yang tampil di sidebar dan daftar anggota.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="profile-username">Username</Label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
            @
          </span>
          <Input
            id="profile-username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="nama.username"
            maxLength={24}
            autoComplete="username"
            className="pl-7"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          3-24 karakter: huruf, angka, titik, garis bawah. Disimpan huruf kecil.
        </p>
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={isPending || !dirty}
        className="h-9 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133] disabled:border disabled:border-border disabled:bg-secondary disabled:text-muted-foreground"
      >
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Save className="size-4" />
        )}
        Simpan profil
      </Button>
    </form>
  );
}
