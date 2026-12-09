import type { MemberStatus, PermissionCode } from "@/types";

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  pending: "Menunggu",
  active: "Aktif",
  rejected: "Ditolak",
  suspended: "Ditangguhkan",
};

export const MEMBER_STATUS_DESCRIPTIONS: Record<MemberStatus, string> = {
  pending: "Menunggu persetujuan Oyabun",
  active: "Anggota aktif",
  rejected: "Pendaftaran ditolak",
  suspended: "Akses ditangguhkan",
};

export interface NavItem {
  href: string;
  label: string;
  icon:
    | "dashboard"
    | "organization"
    | "treasury"
    | "inventory"
    | "kelola"
    | "orders"
    | "orderRequests"
    | "deposits"
    | "depositReview"
    | "payroll"
    | "transactions"
    | "master"
    | "audit"
    | "archives"
    | "announcements"
    | "settings";
  permission?: PermissionCode;
  anyPermission?: PermissionCode[];
  oyabunOnly?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  {
    label: "Utama",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
      {
        href: "/organization",
        label: "Organisasi",
        icon: "organization",
        anyPermission: ["members.manage"],
      },
      { href: "/brankas", label: "Brankas", icon: "inventory" },
      {
        href: "/kelola",
        label: "Kelola Barang",
        icon: "kelola",
        anyPermission: ["catalog.manage", "inventory.manage"],
      },
      { href: "/orders", label: "Order Saya", icon: "orders" },
      {
        href: "/orders/requests",
        label: "Permintaan Order",
        icon: "orderRequests",
        permission: "orders.review",
      },
      { href: "/deposits", label: "Setoran Wajib", icon: "deposits" },
      {
        href: "/deposits/review",
        label: "Verifikasi Setoran",
        icon: "depositReview",
        permission: "deposits.review",
      },
      { href: "/payroll", label: "Pendapatan", icon: "payroll" },
    ],
  },
  {
    label: "Keuangan",
    items: [
      {
        href: "/treasury",
        label: "Brankas Uang",
        icon: "treasury",
        permission: "treasury.read",
      },
      {
        href: "/transactions",
        label: "Transaksi",
        icon: "transactions",
        permission: "treasury.read",
      },
    ],
  },
  {
    label: "Administrasi",
    items: [
      { href: "/master", label: "Master Data", icon: "master", oyabunOnly: true },
      {
        href: "/audit-log",
        label: "Audit Log",
        icon: "audit",
        permission: "audit.read",
      },
      {
        href: "/archives",
        label: "Arsip",
        icon: "archives",
        permission: "archives.manage",
      },
      { href: "/announcements", label: "Pengumuman", icon: "announcements" },
      { href: "/settings", label: "Pengaturan", icon: "settings", oyabunOnly: true },
    ],
  },
];

export function canAccessNavItem(
  item: NavItem,
  permissions: PermissionCode[],
  isOyabun: boolean
) {
  if (isOyabun) return true;
  if (item.oyabunOnly) return false;
  if (item.permission) return permissions.includes(item.permission);
  if (item.anyPermission) {
    return item.anyPermission.some((permission) => permissions.includes(permission));
  }
  return true;
}