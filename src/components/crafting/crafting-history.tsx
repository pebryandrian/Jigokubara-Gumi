import { Hammer, History, PackageCheck } from "lucide-react";
import { CancelCraftingButton } from "@/components/crafting/cancel-crafting-button";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import {
  CRAFTING_STATUS_LABELS,
  type CraftingRequest,
} from "@/types";

interface CraftingHistoryProps {
  requests: CraftingRequest[];
}

export function CraftingHistory({ requests }: CraftingHistoryProps) {
  if (requests.length === 0) {
    return (
      <EmptyState icon={History} title="Belum ada riwayat crafting" />
    );
  }

  return (
    <ul className="divide-y divide-border/60">
      {requests.map((request) => (
        <li key={request.id} className="py-3 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-gold/25 bg-gold/8 text-gold">
                <Hammer className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs leading-snug font-medium text-foreground">
                  {request.recipe_name}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {request.actual_output_quantity === 0 ? (
                    <>
                      {request.batches}× percobaan ·{" "}
                      <span className="font-medium text-status-rejected">
                        semua gagal
                      </span>
                    </>
                  ) : (
                    <>
                      {request.batches}× percobaan · hasil{" "}
                      <span className="inline-flex items-center gap-1 text-status-approved">
                        <PackageCheck className="size-3" />
                        {formatNumber(request.actual_output_quantity ?? request.output_quantity)}{" "}
                        {STOCK_UNIT_LABEL} {request.output_item_name}
                      </span>
                      {request.actual_output_quantity !== null &&
                      request.actual_output_quantity !== undefined &&
                      request.actual_output_quantity !==
                        request.output_quantity ? (
                        <span className="text-muted-foreground">
                          {" "}
                          (perkiraan {formatNumber(request.output_quantity)})
                        </span>
                      ) : null}
                    </>
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  #{request.id.slice(0, 8).toUpperCase()} ·{" "}
                  {formatDateTime(request.created_at)}
                </p>

                {request.items && request.items.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {request.items.map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex items-center gap-1 rounded border border-border/60 bg-background/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                      >
                        <ItemThumb
                          imagePath={item.item_image}
                          size="sm"
                          className="size-4"
                        />
                        {item.item_name}{" "}
                        <span className="tnum text-foreground">
                          {formatNumber(item.quantity)} {STOCK_UNIT_LABEL}
                        </span>
                      </span>
                    ))}
                  </div>
                ) : null}

                {request.note ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Catatan: {request.note}
                  </p>
                ) : null}

                {request.rejection_reason ? (
                  <p className="mt-1 rounded-md border border-status-rejected/25 bg-status-rejected/8 px-2.5 py-1.5 text-[11px] leading-relaxed text-status-rejected">
                    Alasan: {request.rejection_reason}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-col items-end gap-1">
              <StatusBadge
                status={request.status}
                label={CRAFTING_STATUS_LABELS[request.status]}
              />
              {request.status === "menunggu" ? (
                <CancelCraftingButton requestId={request.id} />
              ) : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
