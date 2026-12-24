"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  FormControl,
  FormDescription,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

interface FloatingFieldProps
  extends Omit<React.ComponentProps<typeof Input>, "placeholder" | "className"> {
  /** Nama kolom; tampil di dalam kolom lalu naik ke atas saat diisi/diklik. */
  label: string;
  /** Keterangan singkat di bawah kolom. */
  description?: React.ReactNode;
  /** Tautan atau tombol di kanan baris label, mis. "Lupa kata sandi?". */
  action?: React.ReactNode;
  /** Tombol di dalam kolom sebelah kanan, mis. tampilkan/sembunyikan sandi. */
  trailing?: React.ReactNode;
  className?: string;
  inputClassName?: string;
}

/**
 * Kolom isian dengan label mengapung.
 *
 * Tidak ada teks placeholder di dalam kolom: nama kolomnya sendiri yang duduk
 * di dalam kotak seperti placeholder, lalu meluncur naik ke baris di atas
 * kolom saat kolom diklik atau sudah berisi. Tinggi baris label selalu
 * dicadangkan (`pt-5`), jadi kolom di bawahnya tidak ikut bergeser saat label
 * naik-turun.
 *
 * `placeholder=" "` (satu spasi, tak terlihat) diperlukan supaya peramban mau
 * mencocokkan `:placeholder-shown` — dari situlah CSS tahu kolom masih kosong
 * tanpa perlu state React.
 */
export function FloatingField({
  label,
  description,
  action,
  trailing,
  className,
  inputClassName,
  ...props
}: FloatingFieldProps) {
  return (
    <FormItem className={className}>
      <div className="relative pt-5">
        <FormControl>
          <Input
            placeholder=" "
            className={cn(
              "peer h-11 px-3 placeholder:text-transparent",
              trailing && "pr-10",
              inputClassName
            )}
            {...props}
          />
        </FormControl>

        {trailing ? (
          <span className="absolute top-5 right-1.5 flex h-11 items-center">
            {trailing}
          </span>
        ) : null}

        <FormLabel
          className={cn(
            "pointer-events-none absolute top-5 left-3 h-11 -translate-y-0 px-0 text-sm font-normal text-muted-foreground",
            "transition-all duration-200 ease-out",
            "peer-focus:-translate-y-8 peer-focus:text-[11px] peer-focus:font-medium peer-focus:tracking-[0.04em] peer-focus:text-gold",
            "peer-[:not(:placeholder-shown)]:-translate-y-8 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium peer-[:not(:placeholder-shown)]:tracking-[0.04em]"
          )}
        >
          {label}
        </FormLabel>

        {action ? (
          <span className="absolute top-0 right-0 flex h-5 items-center">
            {action}
          </span>
        ) : null}
      </div>

      {description ? <FormDescription>{description}</FormDescription> : null}
      <FormMessage />
    </FormItem>
  );
}
