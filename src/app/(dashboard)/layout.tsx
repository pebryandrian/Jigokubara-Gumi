import { requireActiveMember } from "@/lib/permissions";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const current = await requireActiveMember();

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
    >
      {children}
    </DashboardShell>
  );
}