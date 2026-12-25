"use client";

import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

interface MobileNavProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  brandName: string;
  children: ReactNode;
}

/**
 * Laci navigasi ponsel. Dimuat malas oleh `DashboardShell` saat menu pertama
 * kali dibuka, sehingga primitif dialog Radix tidak membebani muatan awal
 * halaman di layar lebar.
 */
export function MobileNav({
  open,
  onOpenChange,
  brandName,
  children,
}: MobileNavProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="sidebar-surface w-[290px] gap-0 border-gold/15 bg-sidebar p-0 sm:w-[320px]"
      >
        <SheetTitle className="sr-only">Menu navigasi</SheetTitle>
        <SheetDescription className="sr-only">
          Navigasi halaman {brandName} sesuai izin akun.
        </SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}
