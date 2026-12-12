"use client";

import { useMemo, useState } from "react";
import { Check, ChevronsUpDown, Package, Search } from "lucide-react";
import { ItemThumb } from "@/components/inventory/item-thumb";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { STOCK_UNIT_LABEL } from "@/lib/stock";
import type { ItemStock } from "@/types";
import { formatNumber } from "@/lib/utils";

interface ItemPickerProps {
  items: ItemStock[];
  value: string;
  onChange: (itemId: string) => void;
  /** Barang yang sudah dipakai baris lain; tampil redup dan tidak bisa dipilih. */
  excludeIds?: string[];
  placeholder?: string;
  ariaLabel?: string;
}

interface Group {
  name: string;
  items: ItemStock[];
}

function groupByCategory(items: ItemStock[]): Group[] {
  const groups = new Map<string, ItemStock[]>();

  for (const item of items) {
    const key = item.category_name ?? "Tanpa kategori";
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, list]) => ({
      name,
      items: list.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

export function ItemPicker({
  items,
  value,
  onChange,
  excludeIds = [],
  placeholder = "Pilih barang…",
  ariaLabel = "Pilih barang",
}: ItemPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const selected = items.find((item) => item.id === value) ?? null;
  const excluded = useMemo(() => new Set(excludeIds), [excludeIds]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;

    return items.filter((item) =>
      [item.name, item.subcategory ?? "", item.category_name ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [items, search]);

  const groups = useMemo(() => groupByCategory(filtered), [filtered]);

  const firstSelectable = useMemo(
    () => filtered.find((item) => !excluded.has(item.id)) ?? null,
    [filtered, excluded]
  );

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setSearch("");
  }

  function pick(itemId: string) {
    onChange(itemId);
    setOpen(false);
    setSearch("");
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-expanded={open}
          className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-transparent px-2 text-left text-sm transition-colors hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {selected ? (
            <>
              <ItemThumb
                imagePath={selected.image_path}
                categoryName={selected.category_name}
                size="sm"
                className="size-6"
              />
              <span className="min-w-0 flex-1 truncate text-foreground">
                {selected.name}
              </span>
              <span className="shrink-0 text-[10px] text-muted-foreground">
                {STOCK_UNIT_LABEL}
              </span>
            </>
          ) : (
            <>
              <Package className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {placeholder}
              </span>
            </>
          )}
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[min(22rem,calc(100vw-2.5rem))] overflow-hidden p-0"
      >
        <div className="relative border-b border-border/70 p-2">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && firstSelectable) {
                event.preventDefault();
                pick(firstSelectable.id);
              }
            }}
            placeholder="Cari nama, sub-kategori, atau kategori…"
            aria-label="Cari barang"
            className="h-8 border-border bg-secondary pl-8 text-xs"
          />
        </div>

        <div className="max-h-72 overflow-y-auto overscroll-contain p-1">
          {groups.length === 0 ? (
            <p className="px-3 py-6 text-center text-[11px] text-muted-foreground">
              Tidak ada barang yang cocok.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.name} className="pb-1">
                <p className="sticky top-0 z-10 bg-popover px-2 py-1 text-[9px] tracking-[0.16em] text-muted-foreground uppercase">
                  {group.name}
                </p>
                {group.items.map((item) => {
                  const isSelected = item.id === value;
                  const isExcluded = excluded.has(item.id);

                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isExcluded}
                      onClick={() => pick(item.id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors ${
                        isExcluded
                          ? "cursor-not-allowed opacity-40"
                          : "hover:bg-accent"
                      } ${isSelected ? "bg-gold/10" : ""}`}
                    >
                      <ItemThumb
                        imagePath={item.image_path}
                        categoryName={item.category_name}
                        size="sm"
                        className="size-6"
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-xs ${
                            isSelected
                              ? "font-medium text-gold"
                              : "text-foreground"
                          }`}
                        >
                          {item.name}
                        </span>
                        <span className="block truncate text-[9px] text-muted-foreground">
                          {isExcluded
                            ? "Sudah dipilih di baris lain"
                            : `stok ${formatNumber(item.available_stock)} ${STOCK_UNIT_LABEL}`}
                        </span>
                      </span>
                      {isSelected ? (
                        <Check className="size-3.5 shrink-0 text-gold" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
