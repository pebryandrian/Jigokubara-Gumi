import { NextResponse, type NextRequest } from "next/server";
import { parseDateParam } from "@/lib/dates";
import {
  isExportFormat,
  type ExportTable,
} from "@/lib/export-format";
import { buildExportResponse } from "@/lib/export-response";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { getActivityLogs } from "@/services/audit";
import {
  exportAuditLog,
  exportDeposits,
  exportOrders,
  exportPayroll,
  exportStock,
  exportTransactions,
  isExportDataset,
} from "@/services/export";
import type {
  DepositStatus,
  OrderStatus,
  PermissionCode,
  TreasuryAccountCode,
  TreasuryTransactionStatus,
  TreasuryTransactionType,
} from "@/types";

/**
 * Ekspor data dalam format CSV, Excel (.xlsx), atau PDF. Semua pemeriksaan
 * izin dilakukan di server: tautan unduhan hanya kenyamanan, bukan kontrol
 * keamanan.
 */

const ORDER_STATUSES: OrderStatus[] = [
  "menunggu",
  "disetujui",
  "ditolak",
  "selesai",
  "dibatalkan",
];

const DEPOSIT_STATUSES: DepositStatus[] = [
  "menunggu",
  "diverifikasi",
  "ditolak",
];

const TREASURY_TYPES: TreasuryTransactionType[] = [
  "masuk",
  "keluar",
  "setoran",
  "penarikan",
];

const TREASURY_STATUSES: TreasuryTransactionStatus[] = [
  "menunggu",
  "disetujui",
  "ditolak",
];

function forbidden() {
  return NextResponse.json(
    { error: "Akunmu tidak memiliki izin untuk mengekspor data ini." },
    { status: 403 }
  );
}

function unauthorized() {
  return NextResponse.json(
    { error: "Sesi tidak valid. Silakan masuk kembali." },
    { status: 401 }
  );
}

function pick<T extends string>(values: T[], raw: string | null): T | "all" {
  return values.includes(raw as T) ? (raw as T) : "all";
}

function hasPermission(
  current: NonNullable<Awaited<ReturnType<typeof getCurrentUserWithPermissions>>>,
  code: PermissionCode
) {
  return current.isOyabun || current.permissions.includes(code);
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ dataset: string }> }
) {
  const current = await getCurrentUserWithPermissions();

  if (!current) return unauthorized();
  if (current.profile.status !== "active") return forbidden();

  const { dataset } = await context.params;
  const params = request.nextUrl.searchParams;

  if (!isExportDataset(dataset)) {
    return NextResponse.json(
      { error: "Jenis ekspor tidak dikenal." },
      { status: 404 }
    );
  }

  const rawFormat = (params.get("format") ?? "csv").trim().toLowerCase();
  if (!isExportFormat(rawFormat)) {
    return NextResponse.json(
      { error: "Format ekspor tidak dikenal." },
      { status: 400 }
    );
  }

  const format = rawFormat;
  let table: ExportTable;

  switch (dataset) {
    case "transaksi": {
      if (!hasPermission(current, "treasury.read")) return forbidden();

      const akun = params.get("akun");
      const accountCode: TreasuryAccountCode | "all" =
        akun === "putih" || akun === "merah" ? akun : "all";

      table = await exportTransactions({
        accountCode,
        type: pick(TREASURY_TYPES, params.get("jenis")),
        status: pick(TREASURY_STATUSES, params.get("status")),
        from: parseDateParam(params.get("dari")),
        to: parseDateParam(params.get("sampai")),
        createdBy: params.get("pembuat") ?? undefined,
      });
      break;
    }

    case "withdraw": {
      const canReview = hasPermission(current, "orders.review");

      table = await exportOrders({
        scope: canReview ? "all" : "own",
        userId: current.user.id,
        status: pick(ORDER_STATUSES, params.get("status")),
      });
      break;
    }

    case "setoran": {
      const canReview = hasPermission(current, "deposits.review");

      table = await exportDeposits({
        scope: canReview ? "all" : "own",
        status: pick(DEPOSIT_STATUSES, params.get("status")),
      });
      break;
    }

    case "payroll": {
      const canPay = hasPermission(current, "payroll.pay");

      table = await exportPayroll({
        scope: canPay ? "all" : "own",
        userId: current.user.id,
      });
      break;
    }

    case "stok": {
      if (!hasPermission(current, "inventory.read")) return forbidden();

      table = await exportStock({
        search: params.get("q") ?? undefined,
        categoryId: params.get("kategori") ?? undefined,
      });
      break;
    }

    case "audit": {
      if (!hasPermission(current, "audit.read")) return forbidden();

      table = await exportAuditLog((page) =>
        getActivityLogs(page, {
          perPage: 500,
          action: params.get("aksi") ?? undefined,
          entity: params.get("entitas") ?? undefined,
          from: parseDateParam(params.get("dari")),
          to: parseDateParam(params.get("sampai")),
        })
      );
      break;
    }
  }

  return buildExportResponse(table, format);
}
