import { requireActiveMember } from "@/lib/permissions";
import { getOrganizationSettings } from "@/services/settings";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const current = await requireActiveMember();
  const { settings } = await getOrganizationSettings();

  return (
    <DashboardShell
      user={{
        icName: current.profile.ic_name,
        username: current.profile.username,
        rankName: current.profile.rank?.name ?? null,
        status: current.profile.status,
      }}
      permissions={current.permissions}
      isOyabun={current.isOyabun}
      branding={{
        name: settings.org_name,
        tagline: settings.org_tagline,
        logoUrl: settings.org_logo_url,
        contactDiscord: settings.contact_discord,
      }}
    >
      {children}
    </DashboardShell>
  );
}