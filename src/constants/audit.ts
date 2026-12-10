export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  "member.approve": "Persetujuan anggota",
  "member.reject": "Penolakan anggota",
  "member.change_rank": "Perubahan jabatan",
  "member.change_status": "Perubahan status",
  "bootstrap.oyabun": "Bootstrap Oyabun",
  "category.create": "Kategori baru",
  "category.update": "Perubahan kategori",
  "item.create": "Barang baru",
  "item.update": "Perubahan barang",
  "stock.restock": "Restock stok",
  "stock.koreksi": "Koreksi stok",
  "stock.order": "Stok keluar (order)",
  "stock.setoran": "Stok masuk (setoran)",
  "order.create": "Order baru",
  "order.approve": "ACC order",
  "order.reject": "Penolakan order",
  "order.complete": "Order selesai",
  "order.cancel": "Pembatalan order",
};

export function getActivityActionLabel(action: string) {
  return ACTIVITY_ACTION_LABELS[action] ?? action;
}
