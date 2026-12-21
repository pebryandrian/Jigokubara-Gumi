import { requireActiveMember } from "@/lib/permissions";
import { listPopupAnnouncements } from "@/services/announcements";
import { countUnreadNotifications } from "@/services/notifications";
import { getPendingApprovalCounts } from "@/services/approvals";
import { getOrganizationSettings } from "@/services/settings";
import { DashboardShell } from "@/components/layout/dashboard-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const current = await requireActiveMember();
  const canReviewOrders =
    current.isOyabun || current.permissions.includes("orders.review");
  const canReviewDeposits =
    current.isOyabun || current.permissions.includes("deposits.review");

  const [{ settings }, approvalCounts, popupAnnouncements, notificationCount] =
    await Promise.all([
      getOrganizationSettings(),
      canReviewOrders || canReviewDeposits
        ? getPendingApprovalCounts({ canReviewOrders, canReviewDeposits })
        : Promise.resolve(null),
      listPopupAnnouncements(),
      countUnreadNotifications(),
    ]);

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
      approvalCounts={approvalCounts}
      notificationCount={notificationCount}
      announcements={popupAnnouncements}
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