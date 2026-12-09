import type { PermissionCode } from "@/types";

export const PERMISSION_LABELS: Record<PermissionCode, string> = {
  "members.approve": "Menyetujui pendaftaran anggota",
  "members.manage": "Mengelola anggota",
  "treasury.read": "Melihat brankas & transaksi",
  "treasury.write": "Mencatat transaksi brankas",
  "inventory.read": "Melihat inventaris",
  "inventory.manage": "Mengelola stok inventaris",
  "catalog.manage": "Mengelola katalog & harga",
  "orders.review": "Meninjau permintaan order",
  "deposits.review": "Memverifikasi setoran",
  "deposits.rules": "Mengatur aturan setoran",
  "payroll.pay": "Membayar pendapatan anggota",
  "audit.read": "Membaca audit log",
  "archives.manage": "Mengelola arsip organisasi",
  "announcements.manage": "Mengelola pengumuman",
  "settings.manage": "Mengubah pengaturan organisasi",
};

export const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as PermissionCode[];

export const ANIKI_DEFAULT_PERMISSIONS: PermissionCode[] = [
  "treasury.read",
  "treasury.write",
  "inventory.read",
  "inventory.manage",
  "catalog.manage",
  "orders.review",
  "deposits.review",
  "deposits.rules",
  "payroll.pay",
];