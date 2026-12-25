import { cn } from "@/lib/utils";

interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "relative isolate flex flex-col gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end sm:justify-between",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-5 right-0 -z-10 hidden h-28 w-80 asanoha-overlay opacity-[0.06] [mask-image:linear-gradient(to_left,black,transparent)] lg:block"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-[-1px] left-0 h-px w-36 bg-gradient-to-r from-gold/70 via-gold/30 to-transparent"
      />
      <div className="min-w-0 space-y-2">
        {eyebrow ? (
          <p className="flex items-center gap-2.5 font-heading text-[11px] tracking-[0.36em] text-gold uppercase">
            <span
              aria-hidden="true"
              className="h-px w-5 shrink-0 bg-gradient-to-r from-gold/75 to-gold/20"
            />
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-balance text-2xl font-semibold text-foreground sm:text-3xl">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
          {actions}
        </div>
      ) : null}
    </header>
  );
}