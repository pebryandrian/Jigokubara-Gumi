"use client";

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  BadgeCheck,
  Crown,
  Fingerprint,
  Lock,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { cn } from "@/lib/utils";

const ACCOUNTS = [
  { label: "Uang Putih", kanji: "白", note: "Disnaker · halal" },
  { label: "Uang Merah", kanji: "赤", note: "Haram · terpisah" },
] as const;

const TONE_CLASSES: Record<string, string> = {
  pending: "border-status-pending/30 bg-status-pending/10 text-status-pending",
  approved: "border-status-approved/30 bg-status-approved/10 text-status-approved",
  completed: "border-status-completed/30 bg-status-completed/10 text-status-completed",
};

const TONE_TEXT_CLASSES: Record<string, string> = {
  pending: "text-status-pending",
  approved: "text-status-approved",
  completed: "text-status-completed",
};

const TRACKS = [
  {
    icon: Lock,
    label: "Penarikan dana",
    note: "Butuh persetujuan Oyabun",
    badge: "Menunggu",
    tone: "pending",
  },
  {
    icon: BadgeCheck,
    label: "Setoran wajib",
    note: "Verifikasi menambah stok",
    badge: "Terverifikasi",
    tone: "approved",
  },
  {
    icon: ShieldCheck,
    label: "Pergerakan stok",
    note: "Tidak pernah negatif",
    badge: "Aman",
    tone: "completed",
  },
] as const;

const REST_TRANSFORM = "perspective(1400px) rotateX(0deg) rotateY(0deg)";

export function VaultCard() {
  const [transform, setTransform] = useState(REST_TRANSFORM);

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;

    setTransform(
      `perspective(1400px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg)`
    );
  }

  return (
    <div className="relative min-w-0">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-10 rounded-[3rem] bg-primary/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-10 -bottom-6 h-24 rounded-full bg-gold/10 blur-2xl"
      />

      <div
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setTransform(REST_TRANSFORM)}
        style={{ transform }}
        className="relative rounded-2xl border border-gold/25 bg-[#100819]/95 p-5 shadow-[0_40px_100px_-40px_rgba(0,0,0,0.95)] transition-transform duration-300 ease-out will-change-transform sm:p-6"
      >
        <span aria-hidden className="vault-scan" />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-2xl bg-[radial-gradient(circle_at_top_right,rgba(124,58,237,0.2),transparent_58%)]"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent"
        />

        <div className="relative">
          <div className="flex items-center justify-between gap-3">
            <Logo href={null} size={34} subtitle="Brankas utama" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-medium tracking-[0.18em] text-emerald-300 uppercase">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
              Terkunci
            </span>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2.5">
            {ACCOUNTS.map((account) => (
              <div
                key={account.label}
                className="relative min-w-0 overflow-hidden rounded-xl border border-border/80 bg-[#0b0614]/70 p-3"
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute -top-4 right-1 font-heading text-4xl text-gold/10 select-none"
                >
                  {account.kanji}
                </span>
                <div className="flex items-center gap-1.5 text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
                  <Wallet className="size-3 text-gold/80" />
                  {account.label}
                </div>
                <p
                  className="tnum mt-2 font-heading text-lg tracking-[0.14em] text-gold"
                  aria-label="Saldo tidak ditampilkan pada pratinjau"
                >
                  $ •••••
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {account.note}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-[9px] tracking-[0.22em] text-muted-foreground uppercase">
              <span>Jejak yang dijaga</span>
              <span className="text-gold/60">Pratinjau</span>
            </div>

            {TRACKS.map((track) => (
              <div
                key={track.label}
                className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-white/[0.015] px-2.5 py-2"
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-md border",
                    TONE_CLASSES[track.tone]
                  )}
                >
                  <track.icon className="size-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-foreground">
                    {track.label}
                  </p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {track.note}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-[9px] tracking-[0.12em] uppercase",
                    TONE_TEXT_CLASSES[track.tone]
                  )}
                >
                  {track.badge}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center gap-2 rounded-lg border border-gold/15 bg-gold/[0.05] px-2.5 py-2 text-[10px] text-gold/85">
            <Fingerprint className="size-3.5 shrink-0" />
            Audit log insert-only · tidak dapat diubah
          </div>
        </div>
      </div>

      <div className="float-soft absolute -top-4 left-4 hidden items-center gap-2 rounded-lg border border-gold/25 bg-[#0f0819]/95 px-3 py-2 text-[10px] text-foreground shadow-xl backdrop-blur lg:flex">
        <ShieldCheck className="size-3.5 text-gold" />
        Stok tidak bisa negatif
      </div>
      <div className="float-soft-alt absolute -right-3 -bottom-4 hidden items-center gap-2 rounded-lg border border-primary/40 bg-[#0f0819]/95 px-3 py-2 text-[10px] text-foreground shadow-xl backdrop-blur lg:flex">
        <Crown className="size-3.5 text-gold" />
        Hanya Oyabun
      </div>
    </div>
  );
}
