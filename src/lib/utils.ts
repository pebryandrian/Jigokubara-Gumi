import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatDateTime(
  value: string | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
) {
  if (!value) return "—"

  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
    ...options,
  }).format(new Date(value))
}

export function formatDate(
  value: string | Date | null | undefined,
  options?: Intl.DateTimeFormatOptions
) {
  if (!value) return "—"

  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
    ...options,
  }).format(new Date(value))
}

export function getInitials(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

export function truncate(value: string, maxLength = 80) {
  if (value.length <= maxLength) return value
  return `${value.slice(0, maxLength - 1)}…`
}

/** Angka dengan pemisah ribuan gaya Indonesia, mis. 5500 → "5.500". */
export function formatNumber(value: number) {
  if (!Number.isFinite(value)) return "0"
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(value)
}

/** Ukuran berkas ringkas, mis. 1536 → "1,5 KB". */
export function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) {
    return `${new Intl.NumberFormat("id-ID", {
      maximumFractionDigits: 1,
    }).format(bytes / 1024)} KB`
  }
  return `${new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 1,
  }).format(bytes / (1024 * 1024))} MB`
}