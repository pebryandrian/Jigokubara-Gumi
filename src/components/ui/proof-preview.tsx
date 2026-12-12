"use client";

import { useState } from "react";
import Image from "next/image";
import { ExternalLink, ImageOff, Loader2 } from "lucide-react";

interface ProofPreviewProps {
  /** URL bertanda tangan (signed URL) yang berlaku sementara. */
  url: string;
  alt: string;
}

/**
 * Pratinjau bukti screenshot.
 *
 * Tautan bukti memakai signed URL yang kedaluwarsa setelah satu jam, dan
 * berkasnya bisa saja sudah dihapus. Tanpa penanganan galat, `<Image>` tetap
 * memakan ruang seukuran gambarnya sehingga kartu tampil sebagai kotak kosong
 * besar. Komponen ini menampilkan status memuat, lalu ringkasan ringkas bila
 * gambar gagal dimuat — tetap dengan tautan untuk membuka berkas aslinya.
 */
export function ProofPreview({ url, alt }: ProofPreviewProps) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  if (state === "failed") {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-2 rounded-md border border-border/70 bg-background/30 px-3 py-2 text-xs text-muted-foreground transition-colors hover:border-gold/40 hover:text-gold"
      >
        <ImageOff className="size-3.5 shrink-0" />
        Bukti tidak dapat dimuat
        <ExternalLink className="size-3 shrink-0" />
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="block w-fit overflow-hidden rounded-lg border border-border/70 transition-colors hover:border-gold/40"
    >
      <span className="relative block min-h-24 min-w-40">
        {state === "loading" ? (
          <span className="absolute inset-0 flex items-center justify-center gap-2 bg-background/40 px-4 py-6 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Memuat bukti…
          </span>
        ) : null}
        <Image
          src={url}
          alt={alt}
          width={640}
          height={360}
          unoptimized
          loading="lazy"
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
          className={`max-h-48 w-auto object-contain transition-opacity ${
            state === "ready" ? "opacity-100" : "opacity-0"
          }`}
        />
      </span>
      <span className="block border-t border-border/60 px-3 py-1.5 text-[11px] text-gold">
        Buka bukti
      </span>
    </a>
  );
}
