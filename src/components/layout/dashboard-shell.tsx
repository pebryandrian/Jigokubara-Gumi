"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Archive,
  BadgeCheck,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Database,
  HandCoins,
  Handshake,
  Hammer,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  NotebookText,
  Package,
  PackageOpen,
  ReceiptText,
  Scale,
  ScrollText,
  Search,
  Settings2,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { logoutAction } from "@/app/(auth)/actions";
import {
  NAVIGATION,
  canAccessNavItem,
  type NavItem,
} from "@/constants/navigation";
import { getInitials } from "@/lib/utils";
import type { Announcement, PermissionCode } from "@/types";
import { Logo } from "@/components/layout/logo";
import { AutoRefresh } from "@/components/layout/auto-refresh";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/lib/utils";

const ICONS = {
  dashboard: LayoutDashboard,
  summary: NotebookText,
  finance: Scale,
  organization: Building2,
  treasury: Wallet,
  inventory: Package,
  kelola: Boxes,
  po: PackageOpen,
  orders: ShoppingBag,
  crafting: Hammer,
  business: Handshake,
  orderRequests: ClipboardList,
  approval: ClipboardCheck,
  deposits: HandCoins,
  depositReview: BadgeCheck,
  payroll: ReceiptText,
  transactions: ReceiptText,
  master: Database,
  audit: ScrollText,
  archives: Archive,
  announcements: Megaphone,
  settings: Settings2,
} satisfies Record<NavItem["icon"], typeof LayoutDashboard>;

/* Dua komponen berikut memakai primitif dialog Radix yang cukup berat.
   Keduanya dimuat malas: laci navigasi hanya saat menu ponsel dibuka, dan
   popup pengumuman hanya saat memang ada pengumuman untuk ditampilkan. */
const MobileNav = dynamic(
  () => import("@/components/layout/mobile-nav").then((m) => m.MobileNav),
  { ssr: false }
);

const AnnouncementPopup = dynamic(
  () =>
    import("@/components/announcements/announcement-popup").then(
      (m) => m.AnnouncementPopup
    ),
  { ssr: false }
);

const GlobalSearchDialog = dynamic(
  () =>
    import("@/components/layout/global-search").then(
      (m) => m.GlobalSearchDialog
    ),
  { ssr: false }
);

interface DashboardShellProps {
  children: React.ReactNode;
  user: {
    icName: string;
    username: string;
    rankName: string | null;
    status: string;
  };
  permissions: PermissionCode[];
  isOyabun: boolean;
  approvalCounts?: {
    withdraw: number;
    setoran: number;
    crafting: number;
    bisnis: number;
    total: number;
  } | null;
  notificationCount?: number;
  announcements?: Announcement[];
  branding: {
    name: string;
    tagline: string;
    logoUrl: string;
    contactDiscord?: string;
  };
}

export function DashboardShell({
  children,
  user,
  permissions,
  isOyabun,
  approvalCounts,
  notificationCount = 0,
  announcements = [],
  branding,
}: DashboardShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileOpened, setMobileOpened] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  function openSearch() {
    setSearchOpen(true);
  }

  // Pintasan papan tunjuk: Ctrl+K (Windows/Linux) atau Cmd+K (macOS).
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setSearchOpen(true);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Di layar ponsel, pemanasan potongan laci navigasi setelah halaman siap
  // supaya pembukaan pertama terasa instan. Di layar lebar tidak diunduh.
  useEffect(() => {
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    const timer = window.setTimeout(() => {
      void import("@/components/layout/mobile-nav");
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  const visibleGroups = useMemo(
    () =>
      NAVIGATION.map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          canAccessNavItem(item, permissions, isOyabun)
        ),
      })).filter((group) => group.items.length > 0),
    [permissions, isOyabun]
  );

  const allVisibleItems = useMemo(
    () => visibleGroups.flatMap((group) => group.items),
    [visibleGroups]
  );

  const searchPages = useMemo(
    () =>
      visibleGroups.flatMap((group) =>
        group.items.map((item) => ({
          href: item.href,
          label: item.label,
          group: group.label,
        }))
      ),
    [visibleGroups]
  );

  const activeHref = useMemo(() => {
    return allVisibleItems
      .filter(
        (item) =>
          pathname === item.href || pathname.startsWith(`${item.href}/`)
      )
      .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  }, [allVisibleItems, pathname]);

  const activeLabel =
    allVisibleItems.find((item) => item.href === activeHref)?.label ??
    "Dashboard";

  const settingsContact = branding.contactDiscord ?? "";

  const renderNavigation = (label: string) => (
    <nav
      className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-5"
      aria-label={label}
    >
      {visibleGroups.map((group) => (
        <div key={group.label} className="space-y-1.5">
          <p className="flex items-center gap-2 px-3 font-heading text-[11px] tracking-[0.32em] text-muted-foreground uppercase">
            <span
              aria-hidden="true"
              className="h-px w-3.5 shrink-0 bg-gradient-to-r from-gold/60 to-gold/10"
            />
            {group.label}
          </p>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = ICONS[item.icon];
              const active = activeHref === item.href;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "group relative flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    active
                      ? "border-gold/20 bg-gradient-to-r from-gold/15 via-gold/8 to-transparent text-gold shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                      : "border-transparent text-sidebar-foreground/90 hover:border-gold/10 hover:bg-sidebar-accent/80 hover:text-sidebar-foreground"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1/2 left-0 h-5 w-[3px] -translate-y-1/2 rounded-full bg-gold shadow-[0_0_10px_rgba(224,188,71,0.6)] transition-[opacity,scale] duration-200",
                      active ? "scale-y-100 opacity-100" : "scale-y-0 opacity-0"
                    )}
                    aria-hidden="true"
                  />
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-md border transition-colors duration-200",
                      active
                        ? "border-gold/25 bg-gold/10 text-gold"
                        : "border-transparent text-muted-foreground group-hover:border-gold/15 group-hover:bg-white/[0.04] group-hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 motion-safe:transition-transform motion-safe:duration-200 group-hover:scale-105",
                        active ? "text-gold" : "text-current"
                      )}
                    />
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.href === "/persetujuan" &&
                  approvalCounts &&
                  approvalCounts.total > 0 ? (
                    <span
                      className="badge-pop ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-status-pending px-1.5 text-[11px] font-semibold text-[#0B0614] tabular-nums"
                      title={`${approvalCounts.total} menunggu verifikasi`}
                    >
                      {approvalCounts.total > 99 ? "99+" : approvalCounts.total}
                      <span className="sr-only"> menunggu verifikasi</span>
                    </span>
                  ) : null}
                  {item.href === "/ringkasan" && notificationCount > 0 ? (
                    <span
                      className="badge-pop ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gold px-1.5 text-[11px] font-semibold text-[#0B0614] tabular-nums"
                      title={`${notificationCount} pemberitahuan belum dibaca`}
                    >
                      {notificationCount > 99 ? "99+" : notificationCount}
                      <span className="sr-only"> pemberitahuan belum dibaca</span>
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const userFooter = (
    <div className="shrink-0 border-t border-gold/10 p-3">
      <Link
        href="/profil"
        onClick={() => setMobileOpen(false)}
        title="Buka Profil Saya"
        className="mb-3 flex items-center gap-3 rounded-lg border border-gold/12 bg-gradient-to-r from-gold/8 via-sidebar-accent/50 to-sidebar-accent/25 px-3 py-2.5 transition-colors hover:border-gold/25 hover:from-gold/12 hover:to-sidebar-accent/70"
      >
        <Avatar className="size-9 border border-gold/25">
          <AvatarFallback className="bg-gold/10 text-xs font-semibold text-gold">
            {getInitials(user.icName || user.username)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-foreground">
            {user.icName || `@${user.username}`}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5">
            <p className="truncate text-xs text-muted-foreground">
              @{user.username}
            </p>
            <span className="text-muted-foreground">·</span>
            <p className="truncate text-xs font-medium text-gold/90">
              {user.rankName ?? "Anggota"}
            </p>
          </div>
        </div>
      </Link>
      <div className="flex items-center justify-between gap-2">
        <StatusBadge status={user.status} className="px-2 py-0" />
        <div className="flex items-center gap-0.5">
          <a
            href="/docs/panduan-peran.pdf"
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-gold"
            title="Panduan peran Aniki, Waka, Oyabun (PDF)"
          >
            <BookOpen className="size-4" />
            Panduan
          </a>
          <form action={logoutAction}>
            <Button
              type="submit"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-destructive"
            >
              <LogOut className="size-4" />
              Keluar
            </Button>
          </form>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[276px_1fr]">
      <aside className="sidebar-surface fixed inset-y-0 left-0 z-40 hidden w-[276px] flex-col border-r border-gold/15 lg:flex">
        <div className="relative flex h-[76px] shrink-0 items-center border-b border-gold/12 px-5">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 bottom-[-1px] h-px bg-gradient-to-r from-transparent via-gold/45 to-transparent"
          />
          <Logo
            size={40}
            name={branding.name}
            subtitle={branding.tagline || "Administrasi Organisasi"}
            src={branding.logoUrl || undefined}
          />
        </div>
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={openSearch}
            aria-label="Cari di aplikasi (Ctrl+K)"
            className="flex w-full items-center gap-2.5 rounded-md border border-gold/12 bg-background/35 px-3 py-2 text-left text-xs text-muted-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-colors hover:border-gold/35 hover:text-foreground focus-visible:border-gold/50 focus-visible:ring-2 focus-visible:ring-gold/25 focus-visible:outline-none"
          >
            <Search className="size-4 shrink-0 text-gold/80" />
            <span className="flex-1 truncate">Cari…</span>
            <kbd className="rounded border border-border/80 bg-background/50 px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground">
              Ctrl K
            </kbd>
          </button>
        </div>
        {renderNavigation("Navigasi utama")}
        {userFooter}
      </aside>

      <div className="flex min-h-svh flex-col lg:col-start-2">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border/70 bg-background/85 px-4 backdrop-blur-md lg:hidden">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setMobileOpened(true);
              setMobileOpen(true);
            }}
            aria-label="Buka menu navigasi"
            className="size-9 shrink-0"
          >
            <Menu className="size-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate font-heading text-sm font-semibold tracking-wide text-foreground">
              {activeLabel}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {branding.name}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={openSearch}
            aria-label="Cari di aplikasi"
            className="size-9 shrink-0"
          >
            <Search className="size-5" />
          </Button>
          <Link href="/profil" aria-label="Buka Profil Saya">
            <Avatar className="size-8 border border-gold/25">
              <AvatarFallback className="bg-gold/10 text-xs font-semibold text-gold">
                {getInitials(user.icName || user.username)}
              </AvatarFallback>
            </Avatar>
          </Link>
        </header>

        <main className="relative flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          <div
            key={pathname}
            className="page-enter mx-auto w-full max-w-7xl"
          >
            {children}
          </div>
        </main>

        <footer className="border-t border-border/50 px-4 py-4 sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-7xl text-xs text-muted-foreground">
            <p className="leading-relaxed">
              {branding.name}
              {branding.tagline ? ` · ${branding.tagline}` : ""}
              {settingsContact ? ` · ${settingsContact}` : ""}
            </p>
          </div>
        </footer>
      </div>

      {mobileOpened ? (
        <MobileNav
          open={mobileOpen}
          onOpenChange={setMobileOpen}
          brandName={branding.name}
        >
          <div className="relative flex h-[76px] shrink-0 items-center border-b border-gold/12 px-5">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 bottom-[-1px] h-px bg-gradient-to-r from-transparent via-gold/45 to-transparent"
            />
            <Logo
              size={40}
              name={branding.name}
              subtitle={branding.tagline || "Administrasi Organisasi"}
              src={branding.logoUrl || undefined}
            />
          </div>
          {renderNavigation("Navigasi utama (ponsel)")}
          {userFooter}
        </MobileNav>
      ) : null}

      {searchOpen ? (
        <GlobalSearchDialog
          onOpenChange={setSearchOpen}
          pages={searchPages}
        />
      ) : null}

      {announcements.length > 0 ? (
        <AnnouncementPopup announcements={announcements} />
      ) : null}
      <AutoRefresh />
    </div>
  );
}