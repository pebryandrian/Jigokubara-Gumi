import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import type { CsvValue } from "./csv";
import type { ExportTable } from "./export-format";

/**
 * Pembentuk laporan PDF A4 lanskap dari data ekspor.
 *
 * PDF ditujukan untuk dibaca/dicetak: angka diberi pemisah ribuan Indonesia,
 * teks panjang dipotong maksimal 3 baris per sel, dan jumlah baris dibatasi
 * agar berkas tetap ringan. Untuk data lengkap, arahkan pengguna ke Excel/CSV.
 */

export const PDF_MAX_ROWS = 2000;

const PAGE_WIDTH = 842;
const PAGE_HEIGHT = 595;
const MARGIN_X = 36;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
const BOTTOM_LIMIT = 34;
const FIRST_TABLE_TOP = 520;
const NEXT_TABLE_TOP = 538;
const MAX_CELL_LINES = 3;
const MAX_HEADER_LINES = 3;
const CELL_CHAR_LIMIT = 600;
const PAD_X = 3;
const PAD_Y = 2;

const INK = rgb(0.09, 0.058, 0.137);
const MUTED = rgb(0.39, 0.35, 0.46);
const GOLD = rgb(0.72, 0.58, 0.2);
const HEADER_BG = rgb(0.059, 0.031, 0.098);
const HEADER_TEXT = rgb(1, 1, 1);
const STRIPE = rgb(0.972, 0.965, 0.988);
const BORDER = rgb(0.86, 0.84, 0.9);

const PDF_REPLACEMENTS: Record<string, string> = {
  "\u00a0": " ",
  "\u00ad": "",
  "\u2013": "-",
  "\u2014": "-",
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u2026": "...",
  "\u2022": "-",
};

const numberFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

function pdfNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  return numberFormat.format(value);
}

function isWinAnsiSafe(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    code === 0x20 ||
    (code >= 0x21 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff)
  );
}

/** Pastikan teks aman untuk font standar PDF (WinAnsi). */
function toPdfText(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return pdfNumber(value);
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";

  const cleaned = String(value)
    .replace(/\r\n?/g, " ")
    .replace(/[\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let result = "";

  for (const char of cleaned) {
    if (isWinAnsiSafe(char)) {
      result += char;
      continue;
    }

    if (Object.hasOwn(PDF_REPLACEMENTS, char)) {
      result += PDF_REPLACEMENTS[char];
      continue;
    }

    const base = char.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (base && [...base].every(isWinAnsiSafe)) {
      result += base;
    } else {
      result += "?";
    }
  }

  return result;
}

function measure(font: PDFFont, text: string, size: number): number {
  if (!text) return 0;
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.5;
  }
}

function fitText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string {
  if (measure(font, text, size) <= maxWidth) return text;

  let end = text.length;
  while (
    end > 0 &&
    measure(font, `${text.slice(0, end).trimEnd()}...`, size) > maxWidth
  ) {
    end -= 1;
  }

  return end > 0 ? `${text.slice(0, end).trimEnd()}...` : "";
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  maxLines: number
): string[] {
  if (!text) return [""];

  const fits = (value: string) => measure(font, value, size) <= maxWidth;
  const lines: string[] = [];
  let current = "";

  for (const word of text.split(" ")) {
    if (!word) continue;

    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = "";
    }

    if (fits(word)) {
      current = word;
      continue;
    }

    let chunk = "";
    for (const char of word) {
      if (fits(chunk + char)) {
        chunk += char;
      } else {
        if (chunk) lines.push(chunk);
        if (fits(char)) {
          chunk = char;
        } else {
          lines.push(char);
          chunk = "";
        }
      }
    }
    current = chunk;
  }

  if (current || lines.length === 0) lines.push(current);

  if (lines.length <= maxLines) return lines;

  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 0 && !fits(`${last}...`)) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last}...`;

  return kept;
}

function fitWidths(
  natural: number[],
  minimums: number[],
  total: number
): number[] {
  if (natural.length === 0) return [];

  const minSum = minimums.reduce((acc, value) => acc + value, 0);
  if (minSum >= total) {
    return minimums.map((value) => (value * total) / minSum);
  }

  const desired = natural.map((value, index) =>
    Math.max(value, minimums[index])
  );
  const desiredSum = desired.reduce((acc, value) => acc + value, 0);

  if (desiredSum <= total) {
    const extra = total - desiredSum;
    return desired.map(
      (value) => value + (extra * value) / desiredSum
    );
  }

  const aboveMinimum = desired.map(
    (value, index) => value - minimums[index]
  );
  const aboveSum = aboveMinimum.reduce((acc, value) => acc + value, 0);
  const available = total - minSum;

  if (aboveSum <= 0) {
    const left = total - minSum;
    return minimums.map(
      (value) => value + left / minimums.length
    );
  }

  return minimums.map(
    (value, index) =>
      value + (available * aboveMinimum[index]) / aboveSum
  );
}

function bodyFontSize(columnCount: number): number {
  if (columnCount <= 7) return 8.4;
  if (columnCount <= 10) return 7.6;
  if (columnCount <= 13) return 7;
  return 6.4;
}

function printedAt(date: Date): string {
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);

  return toPdfText(`${formatted} WIB`);
}

interface RowLayout {
  lines: string[][];
  height: number;
}

interface PageLayout {
  rows: RowLayout[];
  first: boolean;
}

function drawFooter(
  page: PDFPage,
  font: PDFFont,
  table: ExportTable,
  pageIndex: number,
  pageCount: number
) {
  page.drawLine({
    start: { x: MARGIN_X, y: 26 },
    end: { x: PAGE_WIDTH - MARGIN_X, y: 26 },
    thickness: 0.4,
    color: BORDER,
  });

  const left = fitText(
    toPdfText(`Jigokubara-gumi · ${table.title}`),
    font,
    7.5,
    CONTENT_WIDTH - 120
  );
  page.drawText(left, {
    x: MARGIN_X,
    y: 15,
    size: 7.5,
    font,
    color: MUTED,
  });

  const label = `Halaman ${pageIndex + 1} dari ${pageCount}`;
  const labelWidth = measure(font, label, 7.5);
  page.drawText(label, {
    x: PAGE_WIDTH - MARGIN_X - labelWidth,
    y: 15,
    size: 7.5,
    font,
    color: MUTED,
  });
}

export async function buildPdf(
  table: ExportTable,
  date = new Date()
): Promise<Uint8Array> {
  const totalRows = table.rows.length;
  const shownRows = table.rows.slice(0, PDF_MAX_ROWS);
  const columnCount = Math.max(1, table.headers.length);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  pdf.setTitle(table.title);
  pdf.setAuthor("Jigokubara-gumi");
  pdf.setSubject(`Ekspor ${table.title}`);
  pdf.setCreator("Jigokubara-gumi");
  pdf.setProducer("Jigokubara-gumi");

  const bodySize = bodyFontSize(columnCount);
  const headerSize = bodySize + 0.3;
  const lineHeight = bodySize * 1.28;
  const headerLineHeight = headerSize * 1.2;

  const displayRows = shownRows.map((row) =>
    table.headers.map((_, column) => toPdfText(row[column]))
  );

  const numeric = table.headers.map((_, column) => {
    let filled = 0;
    let numbers = 0;

    for (const row of shownRows) {
      const value = row[column];
      if (value === null || value === undefined || value === "") continue;
      filled += 1;
      if (typeof value === "number" && Number.isFinite(value)) numbers += 1;
    }

    return numbers > 0 && numbers >= filled * 0.6;
  });

  const minWidths = table.headers.map((header, column) => {
    let longestHeaderWord = 0;
    for (const word of toPdfText(header).split(" ")) {
      if (!word) continue;
      longestHeaderWord = Math.max(
        longestHeaderWord,
        measure(bold, word, headerSize)
      );
    }

    let minimum = Math.max(24, longestHeaderWord + PAD_X * 2);

    if (numeric[column]) {
      for (const row of displayRows) {
        const text = row[column];
        if (text) {
          minimum = Math.max(
            minimum,
            measure(font, text, bodySize) + PAD_X * 2
          );
        }
        if (minimum >= 96) break;
      }
    } else {
      for (const row of displayRows) {
        const text = row[column];
        if (!text) continue;

        let longestWord = 0;
        for (const word of text.slice(0, 160).split(" ")) {
          if (!word) continue;
          longestWord = Math.max(
            longestWord,
            measure(font, word, bodySize)
          );
        }

        minimum = Math.max(
          minimum,
          Math.min(60, longestWord + PAD_X * 2)
        );
        if (minimum >= 60) break;
      }
    }

    return Math.min(96, minimum);
  });

  const naturalWidths = table.headers.map((header, column) => {
    let widest = measure(bold, toPdfText(header), headerSize);
    for (const row of displayRows) {
      const text = row[column];
      if (text) {
        widest = Math.max(
          widest,
          measure(font, text.slice(0, 160), bodySize)
        );
      }
    }

    return Math.min(
      220,
      Math.max(minWidths[column], widest + PAD_X * 2)
    );
  });
  const widths = fitWidths(
    naturalWidths,
    minWidths,
    CONTENT_WIDTH
  );

  const headerLines = table.headers.map((header, column) =>
    wrapText(
      toPdfText(header),
      bold,
      headerSize,
      Math.max(10, widths[column] - PAD_X * 2),
      MAX_HEADER_LINES
    )
  );
  const headerLineCount = Math.max(
    1,
    ...headerLines.map((lines) => lines.length)
  );
  const headerHeight = headerLineCount * headerLineHeight + 8;

  const rowLayouts: RowLayout[] = displayRows.map((row) => {
    const lines = row.map((text, column) => {
      const clipped =
        text.length > CELL_CHAR_LIMIT
          ? `${text.slice(0, CELL_CHAR_LIMIT - 3)}...`
          : text;

      return wrapText(
        clipped,
        font,
        bodySize,
        Math.max(10, widths[column] - PAD_X * 2),
        MAX_CELL_LINES
      );
    });
    const lineCount = Math.max(1, ...lines.map((item) => item.length));

    return {
      lines,
      height: lineCount * lineHeight + PAD_Y * 2,
    };
  });

  const pages: PageLayout[] = [];
  let cursor = 0;
  let first = true;

  while (cursor < rowLayouts.length || pages.length === 0) {
    const tableTop = first ? FIRST_TABLE_TOP : NEXT_TABLE_TOP;
    let available = tableTop - BOTTOM_LIMIT - headerHeight;
    const pageRows: RowLayout[] = [];

    while (
      cursor < rowLayouts.length &&
      rowLayouts[cursor].height <= available
    ) {
      pageRows.push(rowLayouts[cursor]);
      available -= rowLayouts[cursor].height;
      cursor += 1;
    }

    if (pageRows.length === 0 && cursor < rowLayouts.length) {
      pageRows.push(rowLayouts[cursor]);
      cursor += 1;
    }

    pages.push({ rows: pageRows, first });
    first = false;
  }

  const dateLabel = printedAt(date);
  const shownLabel = shownRows.length.toLocaleString("id-ID");
  const totalLabel = totalRows.toLocaleString("id-ID");
  const subtitle =
    totalRows > shownRows.length
      ? `Dicetak ${dateLabel} · ${shownLabel} dari ${totalLabel} baris — gunakan Excel/CSV untuk seluruh data`
      : `Dicetak ${dateLabel} · ${totalLabel} baris`;
  const titleText = toPdfText(table.title);

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const spec = pages[pageIndex];
    const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    const tableTop = spec.first ? FIRST_TABLE_TOP : NEXT_TABLE_TOP;

    if (spec.first) {
      page.drawText(
        fitText(titleText, bold, 14, CONTENT_WIDTH),
        {
          x: MARGIN_X,
          y: PAGE_HEIGHT - 34,
          size: 14,
          font: bold,
          color: INK,
        }
      );
      page.drawText(
        fitText(subtitle, font, 8, CONTENT_WIDTH),
        {
          x: MARGIN_X,
          y: PAGE_HEIGHT - 50,
          size: 8,
          font,
          color: MUTED,
        }
      );
    } else {
      page.drawText(
        fitText(`${titleText} — Lanjutan`, bold, 9.5, CONTENT_WIDTH),
        {
          x: MARGIN_X,
          y: PAGE_HEIGHT - 34,
          size: 9.5,
          font: bold,
          color: INK,
        }
      );
    }

    page.drawLine({
      start: { x: MARGIN_X, y: tableTop + 8 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: tableTop + 8 },
      thickness: 0.8,
      color: GOLD,
      opacity: 0.75,
    });

    let y = tableTop;

    // Header tabel
    page.drawRectangle({
      x: MARGIN_X,
      y: y - headerHeight,
      width: CONTENT_WIDTH,
      height: headerHeight,
      color: HEADER_BG,
    });

    let x = MARGIN_X;
    for (let column = 0; column < columnCount; column += 1) {
      const lines = headerLines[column];
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        const text = lines[lineIndex];
        if (!text) continue;
        const textWidth = measure(bold, text, headerSize);
        page.drawText(text, {
          x: numeric[column]
            ? x + widths[column] - PAD_X - textWidth
            : x + PAD_X,
          y:
            y -
            4 -
            lineIndex * headerLineHeight -
            headerSize * 0.86,
          size: headerSize,
          font: bold,
          color: HEADER_TEXT,
        });
      }
      x += widths[column];
    }

    y -= headerHeight;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_WIDTH - MARGIN_X, y },
      thickness: 0.5,
      color: BORDER,
    });

    // Baris data
    for (let rowIndex = 0; rowIndex < spec.rows.length; rowIndex += 1) {
      const row = spec.rows[rowIndex];

      if (rowIndex % 2 === 1) {
        page.drawRectangle({
          x: MARGIN_X,
          y: y - row.height,
          width: CONTENT_WIDTH,
          height: row.height,
          color: STRIPE,
        });
      }

      let cellX = MARGIN_X;
      for (let column = 0; column < columnCount; column += 1) {
        const lines = row.lines[column] ?? [""];
        for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
          const text = lines[lineIndex];
          if (!text) continue;
          const textWidth = measure(font, text, bodySize);
          page.drawText(text, {
            x: numeric[column]
              ? cellX + widths[column] - PAD_X - textWidth
              : cellX + PAD_X,
            y:
              y -
              PAD_Y -
              lineIndex * lineHeight -
              bodySize * 0.86,
            size: bodySize,
            font,
            color: INK,
          });
        }
        cellX += widths[column];
      }

      y -= row.height;
      page.drawLine({
        start: { x: MARGIN_X, y },
        end: { x: PAGE_WIDTH - MARGIN_X, y },
        thickness: 0.35,
        color: BORDER,
      });
    }

    // Garis vertikal kolom
    let verticalX = MARGIN_X;
    for (let column = 0; column <= columnCount; column += 1) {
      page.drawLine({
        start: { x: verticalX, y: tableTop },
        end: { x: verticalX, y },
        thickness: 0.35,
        color: BORDER,
      });
      if (column < columnCount) verticalX += widths[column];
    }

    drawFooter(page, font, table, pageIndex, pages.length);
  }

  return pdf.save();
}
