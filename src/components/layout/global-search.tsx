"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  LayoutGrid,
  Loader2,
  Megaphone,
  Package,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  globalSearchAction,
  type GlobalSearchGroup,
  type GlobalSearchGroupKey,
  type GlobalSearchResponse,
} from "@/app/(dashboard)/search-actions";
import {
  isSearchableQuery,
  normalizeSearchQuery,
} from "@/lib/search";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface SearchPageLink {
  href: string;
  label: string;
  group: string;
}

interface GlobalSearchDialogProps {
  onOpenChange: (open: boolean) => void;
  /** Halaman yang boleh diakses; tampil sebagai saran saat kotak masih kosong. */
  pages: SearchPageLink[];
}

const GROUP_ICONS = {
  pages: LayoutGrid,
  members: Users,
  items: Package,
  announcements: Megaphone,
  archives: Archive,
} satisfies Record<GlobalSearchGroupKey, typeof LayoutGrid>;

const SEARCH_DEBOUNCE_MS = 220;

export function GlobalSearchDialog({
  onOpenChange,
  pages,
}: GlobalSearchDialogProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const term = normalizeSearchQuery(query);

  // Pencarian dengan debounce; abaikan jawaban lama bila kata kunci berubah.
  // Komponen ini dipasang hanya saat dialog terbuka, jadi state selalu segar.
  useEffect(() => {
    const clean = normalizeSearchQuery(query);
    if (!isSearchableQuery(clean)) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await globalSearchAction({ query: clean });
        if (cancelled) return;
        setResponse(result);
        setError(result.error ?? null);
        setActiveIndex(0);
      } catch {
        if (cancelled) return;
        setResponse(null);
        setError("Pencarian gagal. Periksa koneksi lalu coba lagi.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  function handleQueryChange(value: string) {
    setQuery(value);
    setError(null);
    setActiveIndex(0);
    setResponse(null);
    setLoading(isSearchableQuery(normalizeSearchQuery(value)));
  }

  const initialPages = useMemo<SearchPageLink[]>(
    () => [
      ...pages,
      { href: "/profil", label: "Profil Saya", group: "Akun" },
    ],
    [pages]
  );

  const displayGroups = useMemo<GlobalSearchGroup[]>(() => {
    if (term.length === 0) {
      return [
        {
          key: "pages",
          label: "Halaman",
          items: initialPages.map((page) => ({
            id: `page:${page.href}`,
            title: page.label,
            subtitle: page.group,
            href: page.href,
          })),
        },
      ];
    }
    if (!isSearchableQuery(term)) return [];
    const groups = response?.groups ?? [];
    // Halaman yang cocok (mis. "Brankas", "Brankas Uang") tampil paling atas,
    // lalu kelompok lain mengikuti urutan server.
    return [
      ...groups.filter((group) => group.key === "pages"),
      ...groups.filter((group) => group.key !== "pages"),
    ];
  }, [term, initialPages, response]);

  const flatItems = useMemo(
    () => displayGroups.flatMap((group) => group.items),
    [displayGroups]
  );

  const groupsWithIndex = useMemo(
    () =>
      displayGroups.map((group) => ({
        ...group,
        items: group.items.map((item) => ({
          ...item,
          index: flatItems.findIndex((entry) => entry.id === item.id),
        })),
      })),
    [displayGroups, flatItems]
  );

  useEffect(() => {
    const active = document.getElementById(`search-result-${activeIndex}`);
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function selectHref(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex((index) => (index + 1) % flatItems.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex(
        (index) => (index - 1 + flatItems.length) % flatItems.length
      );
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const item = flatItems[activeIndex];
      if (item) selectHref(item.href);
    }
  }

  const emptyMessage = error
    ? error
    : loading
      ? "Mencari…"
      : term.length > 0 && !isSearchableQuery(term)
        ? "Ketik minimal 2 karakter untuk mencari."
        : term.length >= 2 && response
          ? `Tidak ada hasil untuk “${term}”.`
          : null;

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="surface-panel top-[10%] translate-y-0 gap-0 overflow-hidden border border-gold/20 bg-popover p-0 sm:max-w-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogTitle className="sr-only">Pencarian global</DialogTitle>
        <DialogDescription className="sr-only">
          Cari halaman, anggota, barang, pengumuman, dan arsip di
          Jigokubara-Gumi.
        </DialogDescription>

        <div className="flex items-center gap-2.5 border-b border-border/70 px-4">
          <Search className="size-4 shrink-0 text-gold/80" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Cari halaman, anggota, barang, pengumuman…"
            aria-label="Kata kunci pencarian"
            autoComplete="off"
            spellCheck={false}
            className="h-13 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          {loading ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
          ) : query ? (
            <button
              type="button"
              onClick={() => {
                handleQueryChange("");
                inputRef.current?.focus();
              }}
              aria-label="Hapus pencarian"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <X className="size-4" />
            </button>
          ) : (
            <kbd className="rounded border border-border/80 bg-background/50 px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground">
              Esc
            </kbd>
          )}
        </div>

        <div
          role="listbox"
          aria-label="Hasil pencarian"
          className="max-h-[min(62vh,430px)] min-h-[120px] overflow-y-auto p-2"
        >
          {groupsWithIndex.length === 0 ? (
            <p className="px-3 py-10 text-center text-xs leading-relaxed text-muted-foreground">
              {emptyMessage ?? "Mulai ketik untuk mencari."}
            </p>
          ) : (
            groupsWithIndex.map((group) => {
              const Icon = GROUP_ICONS[group.key];
              return (
                <div key={group.key} className="mb-1 last:mb-0">
                  <p className="px-2.5 py-1.5 text-xs font-medium tracking-[0.16em] text-muted-foreground uppercase">
                    {group.label}
                  </p>
                  <ul>
                    {group.items.map((item) => {
                      const active = item.index === activeIndex;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            id={`search-result-${item.index}`}
                            role="option"
                            aria-selected={active}
                            onMouseEnter={() => setActiveIndex(item.index)}
                            onClick={() => selectHref(item.href)}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                              active
                                ? "bg-gold/10 text-foreground"
                                : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                            )}
                          >
                            <Icon
                              className={cn(
                                "size-4 shrink-0",
                                active ? "text-gold" : "text-muted-foreground"
                              )}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">
                                {item.title}
                              </span>
                              {item.subtitle ? (
                                <span className="block truncate text-xs text-muted-foreground">
                                  {item.subtitle}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-4 py-2.5 text-xs text-muted-foreground">
          <span>↑↓ pilih · Enter buka · Esc tutup</span>
          <kbd className="rounded border border-border/80 bg-background/50 px-1.5 py-0.5 font-mono text-xs leading-none">
            Ctrl K
          </kbd>
        </div>
      </DialogContent>
    </Dialog>
  );
}
