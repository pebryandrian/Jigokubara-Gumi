"use client";

import { useEffect, useRef } from "react";

/** Mengambil gambar pertama dari clipboard sebuah event paste, bila ada. */
export function extractPastedImage(event: ClipboardEvent): File | null {
  const clipboard = event.clipboardData;
  if (!clipboard) return null;

  let file: File | null = null;

  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      file = item.getAsFile();
      if (file) break;
    }
  }

  if (!file) {
    file =
      Array.from(clipboard.files ?? []).find((candidate) =>
        candidate.type.startsWith("image/")
      ) ?? null;
  }

  if (!file) return null;

  // Nama dari clipboard kadang tanpa ekstensi; unggahan butuh ekstensi
  // agar path di Storage benar.
  const hasExtension = /\.[a-z0-9]+$/i.test(file.name ?? "");
  if (hasExtension) return file;

  const extension =
    file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : "jpg";

  return new File([file], `tempel-${Date.now()}.${extension}`, {
    type: file.type || "image/png",
  });
}

/** Mendengarkan Ctrl+V berisi gambar selama `enabled` bernilai true. */
export function usePasteImage(
  enabled: boolean,
  onFile: (file: File) => void
) {
  const handlerRef = useRef(onFile);

  useEffect(() => {
    handlerRef.current = onFile;
  }, [onFile]);

  useEffect(() => {
    if (!enabled) return;

    function handlePaste(event: ClipboardEvent) {
      const file = extractPastedImage(event);
      if (!file) return;
      event.preventDefault();
      handlerRef.current(file);
    }

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [enabled]);
}
