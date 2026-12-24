import { deflateRawSync } from "node:zlib";
import type { CsvValue } from "./csv";
import type { ExportTable } from "./export-format";

/**
 * Pembentuk berkas .xlsx sederhana tanpa pustaka tambahan.
 *
 * Satu buku kerja berisi satu lembar: baris judul kolom dibekukan, filter
 * otomatis aktif, header diberi warna gelap, dan angka disimpan sebagai sel
 * angka asli (bukan teks) supaya bisa dihitung di Excel. Teks selalu ditulis
 * sebagai inlineStr, tidak pernah sebagai rumus, sehingga nilai seperti
 * "=1+1" tetap aman dibuka.
 */

const XML_HEADER =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAX_CELL_LENGTH = 32_767;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const INVALID_SHEET_CHARS = /[\\/?*[\]:]/g;
const DOS_DATE_1980 = 33;

const CONTENT_TYPES = `${XML_HEADER}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

const ROOT_RELS = `${XML_HEADER}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

const WORKBOOK_RELS = `${XML_HEADER}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

const STYLES = `${XML_HEADER}
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2">
<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/><family val="2"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F0819"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1">
<border><left/><right/><top/><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
</cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
</cellXfs>
<cellStyles count="1">
<cellStyle name="Normal" xfId="0" builtinId="0"/>
</cellStyles>
</styleSheet>`;

function cleanText(value: string): string {
  return value.replace(CONTROL_CHARS, "").slice(0, MAX_CELL_LENGTH);
}

function xmlText(value: string): string {
  return cleanText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function xmlAttr(value: string): string {
  return xmlText(value).replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function safeSheetName(value: string): string {
  const cleaned = value
    .replace(INVALID_SHEET_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 31);

  return cleaned || "Data";
}

function columnName(index: number): string {
  let n = index + 1;
  let name = "";

  while (n > 0) {
    const remainder = (n - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    n = Math.floor((n - 1) / 26);
  }

  return name;
}

function visibleLength(value: CsvValue): number {
  if (value === null || value === undefined) return 0;

  const text = String(value);
  return text
    .split(/\r?\n/)
    .reduce((longest, line) => Math.max(longest, line.length), 0);
}

function columnWidths(table: ExportTable): number[] {
  return table.headers.map((header, column) => {
    let longest = visibleLength(header);

    for (const row of table.rows) {
      longest = Math.max(longest, visibleLength(row[column]));
    }

    return Math.min(48, Math.max(10, longest + 2));
  });
}

function cellXml(
  reference: string,
  value: CsvValue,
  style: 0 | 1 = 0
): string {
  const styleAttr = style === 1 ? ' s="1"' : "";

  if (value === null || value === undefined) {
    return style === 1 ? `<c r="${reference}"${styleAttr}/>` : "";
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${reference}"${styleAttr}><v>${String(value)}</v></c>`;
  }

  if (typeof value === "boolean") {
    return `<c r="${reference}"${styleAttr} t="b"><v>${value ? 1 : 0}</v></c>`;
  }

  const text = cleanText(String(value));
  if (text.length === 0) {
    return style === 1 ? `<c r="${reference}"${styleAttr}/>` : "";
  }

  return `<c r="${reference}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${xmlText(
    text
  )}</t></is></c>`;
}

function workbookXml(table: ExportTable): string {
  return `${XML_HEADER}
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${xmlAttr(safeSheetName(table.sheetName))}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
}

function sheetXml(table: ExportTable): string {
  const columnCount = Math.max(1, table.headers.length);
  const lastColumn = columnName(columnCount - 1);
  const lastRow = table.rows.length + 1;
  const widths = columnWidths(table);

  const columns = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
    )
    .join("");

  const headerCells = table.headers
    .map((header, index) =>
      cellXml(`${columnName(index)}1`, header, 1)
    )
    .join("");

  const rows = table.rows
    .map((row, rowIndex) => {
      const rowNumber = rowIndex + 2;
      const cells = table.headers
        .map((_, columnIndex) =>
          cellXml(`${columnName(columnIndex)}${rowNumber}`, row[columnIndex])
        )
        .join("");

      return `<row r="${rowNumber}">${cells}</row>`;
    })
    .join("");

  return `${XML_HEADER}
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastColumn}${lastRow}"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${columns}</cols>
<sheetData><row r="1" ht="22" customHeight="1">${headerCells}</row>${rows}</sheetData>
<autoFilter ref="A1:${lastColumn}${lastRow}"/>
</worksheet>`;
}

// ------------------------------------------------------------
// ZIP (deflate) sederhana untuk kemasan .xlsx
// ------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value =
        value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }

  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;

  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const time = (hours << 11) | (minutes << 5) | seconds;
  const dateBits = ((year - 1980) << 9) | (month << 5) | day;

  return {
    time,
    date: dateBits || DOS_DATE_1980,
  };
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function zipEntries(entries: ZipEntry[], date = new Date()): Buffer {
  const stamp = dosDateTime(date);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = entry.data;
    const compressed = deflateRawSync(data, { level: 6 });
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    locals.push(local, name, compressed);
    centrals.push(central, name);
    offset += local.length + name.length + compressed.length;
  }

  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, ...centrals, eocd]);
}

export function buildXlsx(table: ExportTable, date = new Date()): Buffer {
  const entries: ZipEntry[] = [
    {
      name: "[Content_Types].xml",
      data: Buffer.from(CONTENT_TYPES, "utf8"),
    },
    { name: "_rels/.rels", data: Buffer.from(ROOT_RELS, "utf8") },
    {
      name: "xl/workbook.xml",
      data: Buffer.from(workbookXml(table), "utf8"),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from(WORKBOOK_RELS, "utf8"),
    },
    { name: "xl/styles.xml", data: Buffer.from(STYLES, "utf8") },
    {
      name: "xl/worksheets/sheet1.xml",
      data: Buffer.from(sheetXml(table), "utf8"),
    },
  ];

  return zipEntries(entries, date);
}
