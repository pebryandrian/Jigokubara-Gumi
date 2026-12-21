"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone, Pin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/utils";
import type { Announcement } from "@/types";

const STORAGE_KEY = "jkg-announcement-popup-seen";

type SeenMap = Record<string, string>;

/** Pengumuman yang sudah ditutup dicatat per id + updated_at di sesi browser. */
function readSeen(): SeenMap {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as SeenMap;
  } catch {
    return {};
  }
}

function writeSeen(map: SeenMap) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Penyimpanan sesi bisa diblokir (mode privat); popup tetap tampil.
  }
}

interface AnnouncementPopupProps {
  announcements: Announcement[];
}

/**
 * Popup pengumuman yang tampil saat anggota memasuki aplikasi.
 *
 * Satu pengumuman tampil pada satu waktu. Setelah ditutup, pengumuman itu
 * tidak muncul lagi selama sesi browser (kecuali isinya diubah pengelola);
 * membuka tab/jendela baru akan menampilkannya lagi.
 */
export function AnnouncementPopup({ announcements }: AnnouncementPopupProps) {
  const [queue, setQueue] = useState<Announcement[]>([]);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const seen = readSeen();
    const pending = announcements.filter(
      (item) => seen[item.id] !== item.updated_at
    );
    // Sinkronisasi dengan sessionStorage yang hanya ada di browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQueue(pending);
    setIndex(0);
  }, [announcements]);

  const current = index < queue.length ? queue[index] : null;
  const total = queue.length;

  function markSeen(item: Announcement) {
    const seen = readSeen();
    seen[item.id] = item.updated_at;
    writeSeen(seen);
  }

  function dismissCurrent() {
    if (!current) return;
    markSeen(current);
    if (index + 1 < queue.length) {
      setIndex(index + 1);
    } else {
      setQueue([]);
      setIndex(0);
    }
  }

  function dismissAll() {
    const seen = readSeen();
    for (const item of queue.slice(index)) {
      seen[item.id] = item.updated_at;
    }
    writeSeen(seen);
    setQueue([]);
    setIndex(0);
  }

  return (
    <Dialog
      open={Boolean(current)}
      onOpenChange={(open) => {
        if (!open) dismissCurrent();
      }}
    >
      {current ? (
        <DialogContent className="surface-panel max-h-[90vh] overflow-y-auto border-gold/25 sm:max-w-lg">
          <DialogHeader className="gap-3">
            <div className="flex items-start gap-3 pr-6">
              <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg border border-gold/25 bg-gold/10 text-gold">
                <Megaphone className="size-5" />
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium tracking-[0.18em] text-gold/85 uppercase">
                    Pengumuman
                  </span>
                  {current.is_pinned ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-gold/45 bg-gold/12 px-2 py-0.5 text-xs text-gold"
                    >
                      <Pin className="size-2.5" />
                      Disematkan
                    </Badge>
                  ) : null}
                </div>
                <DialogTitle className="font-heading text-lg leading-snug font-semibold text-foreground">
                  {current.title}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {current.author_name ?? "Pengelola"} ·{" "}
                  {formatDateTime(current.published_at)}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="rounded-lg border border-gold/20 bg-background/40 px-4 py-3">
            <p className="text-sm leading-relaxed whitespace-pre-line text-foreground">
              {current.body}
            </p>
          </div>

          <DialogFooter className="items-center gap-2 sm:items-center">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-gold sm:mr-auto"
            >
              <Link href="/announcements" onClick={dismissAll}>
                Semua pengumuman
              </Link>
            </Button>
            {total > 1 ? (
              <span className="tnum text-xs text-muted-foreground">
                {index + 1} / {total}
              </span>
            ) : null}
            <Button
              type="button"
              size="sm"
              onClick={dismissCurrent}
              className="h-8 gap-1.5 bg-gold text-xs font-medium text-[#0B0614] hover:bg-[#c5a133]"
            >
              {total > 1 && index + 1 < total ? "Berikutnya" : "Mengerti"}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
