import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PaginationProps {
  page: number;
  totalPages: number;
  makeHref: (page: number) => string;
  className?: string;
  label?: string;
}

export function Pagination({
  page,
  totalPages,
  makeHref,
  className,
  label = "halaman",
}: PaginationProps) {
  if (totalPages <= 1) return null;

  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between",
        className
      )}
    >
      <p className="text-[11px] text-muted-foreground">
        Halaman <span className="tnum font-medium text-foreground">{page}</span>{" "}
        dari <span className="tnum font-medium text-foreground">{totalPages}</span>{" "}
        {label}
      </p>
      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Button asChild variant="outline" size="sm" className="h-8 gap-1">
            <Link href={makeHref(page - 1)}>
              <ChevronLeft className="size-3.5" />
              Sebelumnya
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled className="h-8 gap-1">
            <ChevronLeft className="size-3.5" />
            Sebelumnya
          </Button>
        )}
        {page < totalPages ? (
          <Button asChild variant="outline" size="sm" className="h-8 gap-1">
            <Link href={makeHref(page + 1)}>
              Berikutnya
              <ChevronRight className="size-3.5" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled className="h-8 gap-1">
            Berikutnya
            <ChevronRight className="size-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}