import "server-only";

import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export interface OrganizationSettings {
  org_name: string;
  org_tagline: string;
  org_logo_url: string;
  contact_discord: string;
}

export const SETTINGS_DEFAULTS: OrganizationSettings = {
  org_name: "Jigokubara-Gumi",
  org_tagline: "FiveM Kotakita",
  org_logo_url: "",
  contact_discord: "",
};

export interface SettingsResult {
  settings: OrganizationSettings;
  updatedAt: string | null;
  updatedBy: string | null;
  error?: string;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const entries = Object.values(value as Record<string, unknown>);
    return entries.length === 1 && typeof entries[0] === "string"
      ? (entries[0] as string)
      : "";
  }
  return String(value);
}

/**
 * Pengaturan organisasi dipakai beberapa tempat (sidebar, footer,
 * halaman pengaturan), jadi hasilnya di-cache per request.
 */
export const getOrganizationSettings = cache(
  async (): Promise<SettingsResult> => {
    const supabase = await createClient();

    const { data, error } = await supabase
      .from("organization_settings")
      .select("key, value, updated_at, updated_by")
      .in("key", [
        "org_name",
        "org_tagline",
        "org_logo_url",
        "contact_discord",
      ]);

    if (error) {
      return {
        settings: { ...SETTINGS_DEFAULTS },
        updatedAt: null,
        updatedBy: null,
        error: "Pengaturan tidak dapat dimuat.",
      };
    }

    const rows = (data ?? []) as {
      key: string;
      value: unknown;
      updated_at: string;
      updated_by: string | null;
    }[];

    const settings: OrganizationSettings = { ...SETTINGS_DEFAULTS };
    let updatedAt: string | null = null;
    let updatedBy: string | null = null;

    for (const row of rows) {
      if (row.key in settings) {
        const text = asText(row.value);
        if (text !== "") {
          settings[row.key as keyof OrganizationSettings] = text;
        }
      }
      if (!updatedAt || row.updated_at > updatedAt) {
        updatedAt = row.updated_at;
        updatedBy = row.updated_by;
      }
    }

    return { settings, updatedAt, updatedBy };
  }
);

/** Versi ringkas untuk shell layout: tidak pernah melempar error. */
export async function getShellBranding(): Promise<{
  name: string;
  tagline: string;
  logoUrl: string;
}> {
  const { settings } = await getOrganizationSettings();

  return {
    name: settings.org_name,
    tagline: settings.org_tagline,
    logoUrl: settings.org_logo_url,
  };
}
