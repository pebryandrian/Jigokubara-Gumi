export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  "member.approve": "Persetujuan anggota",
  "member.reject": "Penolakan anggota",
  "member.change_rank": "Perubahan jabatan",
  "member.change_status": "Perubahan status",
  "bootstrap.oyabun": "Bootstrap Oyabun",
};

export function getActivityActionLabel(action: string) {
  return ACTIVITY_ACTION_LABELS[action] ?? action;
}