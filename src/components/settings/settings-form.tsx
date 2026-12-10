"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageIcon, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { saveOrganizationSettingsAction } from "@/app/(dashboard)/settings/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OrganizationSettings } from "@/services/settings";

interface SettingsFormProps {
  settings: OrganizationSettings;
}

export function SettingsForm({ settings }: SettingsFormProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const [orgName, setOrgName] = useState(settings.org_name);
  const [tagline, setTagline] = useState(settings.org_tagline);
  const [logoUrl, setLogoUrl] = useState(settings.org_logo_url);
  const [discord, setDiscord] = useState(settings.contact_discord);

  function handleSubmit() {
    setError(null);

    if (orgName.trim().length < 2) {
      setError("Nama organisasi minimal 2 karakter.");
      return;
    }

    startTransition(async () => {
      const result = await saveOrganizationSettingsAction({
        org_name: orgName.trim(),
        org_tagline: tagline.trim(),
        org_logo_url: logoUrl.trim(),
        contact_discord: discord.trim(),
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      toast.success(result.message ?? "Pengaturan disimpan.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="settings-org-name">Nama organisasi</Label>
          <Input
            id="settings-org-name"
            value={orgName}
            onChange={(event) => setOrgName(event.target.value)}
            placeholder="Jigokubara-Gumi"
            maxLength={60}
          />
          <p className="text-[10px] text-muted-foreground">
            Tampil di sidebar, header ponsel, dan footer.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="settings-tagline">Tagline</Label>
          <Input
            id="settings-tagline"
            value={tagline}
            onChange={(event) => setTagline(event.target.value)}
            placeholder="FiveM Kotakita"
            maxLength={80}
          />
          <p className="text-[10px] text-muted-foreground">
            Baris kecil di bawah nama organisasi.
          </p>
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="settings-logo">URL logo (opsional)</Label>
          <div className="flex items-center gap-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-background/50 text-muted-foreground">
              <ImageIcon className="size-4" />
            </span>
            <Input
              id="settings-logo"
              value={logoUrl}
              onChange={(event) => setLogoUrl(event.target.value)}
              placeholder="/images/jigokubara-mark.png"
              maxLength={300}
            />
          </div>
          <p className="text-[10px] text-muted-foreground">
            Kosongkan untuk memakai logo bawaan. Harus diawali{" "}
            <code className="text-foreground/80">/</code> atau{" "}
            <code className="text-foreground/80">https://</code>.
          </p>
        </div>

        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor="settings-discord">Kontak Discord (opsional)</Label>
          <Input
            id="settings-discord"
            value={discord}
            onChange={(event) => setDiscord(event.target.value)}
            placeholder="discord.gg/kotakita atau @jigokubara"
            maxLength={120}
          />
          <p className="text-[10px] text-muted-foreground">
            Ditampilkan pada footer sebagai kanal bantuan anggota.
          </p>
        </div>
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button
          type="button"
          onClick={handleSubmit}
          disabled={isPending}
          className="h-8 gap-1.5 bg-gold text-[#0B0614] hover:bg-[#c5a133]"
        >
          {isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Save className="size-3.5" />
          )}
          Simpan pengaturan
        </Button>
      </div>
    </div>
  );
}
