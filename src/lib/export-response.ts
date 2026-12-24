import { buildCsvRows, csvResponse, exportFilename } from "./csv";
import type { ExportFormat, ExportTable } from "./export-format";
import { buildPdf } from "./pdf";
import { buildXlsx } from "./xlsx";

function fileResponse(
  filename: string,
  contentType: string,
  body: BodyInit
): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function buildExportResponse(
  table: ExportTable,
  format: ExportFormat,
  date = new Date()
): Promise<Response> {
  const filename = exportFilename(table.baseName, format, date);

  if (format === "csv") {
    return csvResponse(filename, buildCsvRows(table.headers, table.rows));
  }

  if (format === "xlsx") {
    return fileResponse(
      filename,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      new Uint8Array(buildXlsx(table, date))
    );
  }

  const pdf = await buildPdf(table, date);
  return fileResponse(filename, "application/pdf", new Uint8Array(pdf));
}
