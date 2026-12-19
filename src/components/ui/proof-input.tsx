"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { ImagePlus, X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { ACCEPTED_PROOF_TYPES } from "@/lib/proof-upload";
import { extractPastedImage } from "@/lib/paste-image";

interface ProofInputProps {
  id: string;
  previewUrl: string | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  label?: string;
  uploadLabel?: string;
}

interface PasteTarget {
  getRoot: () => HTMLElement | null;
  isDisabled: () => boolean;
  receive: (file: File) => void;
}

const targets = new Set<PasteTarget>();
let pasteListenerAttached = false;

function pickTarget(): PasteTarget | null {
  const available = [...targets].filter(
    (target) => !target.isDisabled() && target.getRoot()
  );
  if (available.length <= 1) return available[0] ?? null;

  // Bila ada lebih dari satu input gambar terpasang (mis. dua form di
  // halaman yang sama), utamakan yang berada di dialog terbuka atau yang
  // memuat elemen sedang difokuskan.
  const active = document.activeElement as HTMLElement | null;
  const focused = available.find(
    (target) => active && target.getRoot()?.contains(active)
  );
  if (focused) return focused;

  const inDialog = available.find((target) =>
    target.getRoot()?.closest('[role="dialog"]')
  );
  return inDialog ?? available[0];
}

function handleDocumentPaste(event: ClipboardEvent) {
  const file = extractPastedImage(event);
  if (!file) return;
  const target = pickTarget();
  if (!target) return;
  event.preventDefault();
  target.receive(file);
}

/**
 * Kolom bukti screenshot: bisa pilih berkas lewat klik atau tempel gambar
 * langsung dengan Ctrl+V. Validasi dan pratinjau tetap diurus pemanggil
 * lewat `onChange`.
 */
export function ProofInput({
  id,
  previewUrl,
  onChange,
  disabled = false,
  label = "Bukti screenshot (opsional)",
  uploadLabel = "Unggah screenshot",
}: ProofInputProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);

  useEffect(() => {
    onChangeRef.current = onChange;
    disabledRef.current = disabled;
  });

  useEffect(() => {
    const target: PasteTarget = {
      getRoot: () => rootRef.current,
      isDisabled: () => disabledRef.current,
      receive: (file) => onChangeRef.current(file),
    };
    targets.add(target);
    if (!pasteListenerAttached) {
      document.addEventListener("paste", handleDocumentPaste);
      pasteListenerAttached = true;
    }
    return () => {
      targets.delete(target);
    };
  }, []);

  // Saat pratinjau dikosongkan dari luar (mis. setelah kirim), kosongkan
  // juga input berkas agar memilih berkas yang sama tetap memicu onChange.
  useEffect(() => {
    if (!previewUrl && fileInput.current) {
      fileInput.current.value = "";
    }
  }, [previewUrl]);

  return (
    <div ref={rootRef} className="space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>

      {previewUrl ? (
        <div className="relative overflow-hidden rounded-lg border border-border bg-background/60">
          <Image
            src={previewUrl}
            alt="Pratinjau bukti"
            width={480}
            height={270}
            unoptimized
            className="max-h-28 w-full object-contain"
          />
          <button
            type="button"
            onClick={() => {
              onChange(null);
              if (fileInput.current) fileInput.current.value = "";
            }}
            disabled={disabled}
            className="absolute top-1.5 right-1.5 inline-flex size-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground hover:text-destructive disabled:opacity-50"
            aria-label="Hapus bukti"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-muted-foreground/35 bg-background/40 px-3 py-4 text-center transition-colors hover:border-gold/60 hover:bg-gold/[0.06]"
        >
          <ImagePlus className="size-4 text-gold/70" />
          <span className="text-xs text-foreground">{uploadLabel}</span>
          <span className="text-xs text-muted-foreground">
            PNG/JPG/WEBP · maks 5 MB
          </span>
          <span className="text-[11px] text-muted-foreground">
            atau tempel gambar dengan Ctrl+V
          </span>
        </label>
      )}

      {previewUrl ? (
        <p className="text-[11px] text-muted-foreground">
          Tekan Ctrl+V untuk mengganti bukti.
        </p>
      ) : null}

      <input
        ref={fileInput}
        id={id}
        type="file"
        accept={ACCEPTED_PROOF_TYPES.join(",")}
        className="sr-only"
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          if (file) onChange(file);
        }}
      />
    </div>
  );
}
