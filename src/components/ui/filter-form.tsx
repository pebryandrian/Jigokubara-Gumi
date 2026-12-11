"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export interface FilterField {
  kind: "search" | "select" | "date";
  name: string;
  label: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  defaultValue: string;
  /** Nilai yang tidak perlu ditulis ke URL (mis. "all", "nama"). */
  omit?: string[];
}

interface FilterFormProps {
  action: string;
  fields: FilterField[];
  resetHref: string;
  showReset: boolean;
  /** Parameter tetap yang selalu ikut di URL (mis. tab aktif). */
  baseParams?: Record<string, string>;
}

export function FilterForm({
  action,
  fields,
  resetHref,
  showReset,
  baseParams,
}: FilterFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((field) => [field.name, field.defaultValue]))
  );

  const fieldMap = useMemo(
    () => new Map(fields.map((field) => [field.name, field])),
    [fields]
  );

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function buildUrl(next: Record<string, string>) {
    const search = new URLSearchParams();

    for (const [name, value] of Object.entries(baseParams ?? {})) {
      if (value) search.set(name, value);
    }

    for (const [name, value] of Object.entries(next)) {
      const field = fieldMap.get(name);
      if (!field) continue;
      if (!value) continue;
      if (field.omit?.includes(value)) continue;
      search.set(name, value);
    }

    const query = search.toString();
    return query ? `${action}?${query}` : action;
  }

  function navigate(next: Record<string, string>) {
    startTransition(() => {
      router.replace(buildUrl(next), { scroll: false });
    });
  }

  function handleChange(name: string, value: string) {
    const next = { ...values, [name]: value };
    setValues(next);

    const field = fieldMap.get(name);

    if (field?.kind === "search") {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => navigate(next), 350);
      return;
    }

    if (timer.current) clearTimeout(timer.current);
    navigate(next);
  }

  return (
    <form
      method="get"
      action={action}
      onSubmit={(event) => {
        event.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        navigate(values);
      }}
      className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]"
    >
      {fields.map((field) =>
        field.kind === "search" ? (
          <div key={field.name} className="relative min-w-0">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              name={field.name}
              value={values[field.name] ?? ""}
              onChange={(event) => handleChange(field.name, event.target.value)}
              onBlur={() => {
                if (!timer.current) return;
                clearTimeout(timer.current);
                timer.current = null;
                navigate(values);
              }}
              placeholder={field.placeholder}
              className="h-9 pl-9"
              aria-label={field.label}
            />
          </div>
        ) : field.kind === "date" ? (
          <Input
            key={field.name}
            type="date"
            name={field.name}
            value={values[field.name] ?? ""}
            onChange={(event) => handleChange(field.name, event.target.value)}
            aria-label={field.label}
            title={field.label}
            className="h-9 text-xs"
          />
        ) : (
          <select
            key={field.name}
            name={field.name}
            value={values[field.name] ?? ""}
            onChange={(event) => handleChange(field.name, event.target.value)}
            aria-label={field.label}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {field.options?.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )
      )}

      <div className="flex items-center gap-2">
        {isPending ? (
          <span className="inline-flex h-9 items-center gap-1.5 text-[11px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Memuat
          </span>
        ) : null}
        {showReset ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 text-muted-foreground"
            onClick={() => {
              if (timer.current) clearTimeout(timer.current);
              setValues(
                Object.fromEntries(
                  fields.map((field) => [field.name, ""])
                )
              );
              startTransition(() => {
                router.replace(resetHref, { scroll: false });
              });
            }}
          >
            Reset
          </Button>
        ) : null}
      </div>
    </form>
  );
}
