import type { LucideIcon } from "lucide-react";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { GoldDivider } from "@/components/layout/gold-divider";
import { Badge } from "@/components/ui/badge";

interface ModulePlaceholderProps {
  eyebrow?: string;
  title: string;
  description: string;
  icon: LucideIcon;
  features: { title: string; description: string }[];
  accessNote: string;
}

export function ModulePlaceholder({
  eyebrow = "Modul Organisasi",
  title,
  description,
  icon: Icon,
  features,
  accessNote,
}: ModulePlaceholderProps) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={
          <Badge
            variant="outline"
            className="gap-1.5 border-gold/30 bg-gold/8 px-2.5 py-1 text-[10px] tracking-[0.18em] text-gold uppercase"
          >
            <Sparkles className="size-3" />
            Segera Hadir
          </Badge>
        }
      />

      <section className="surface-panel relative overflow-hidden rounded-xl p-6 sm:p-8">
        <div className="pointer-events-none absolute inset-0 asanoha-overlay opacity-[0.05]" />
        <div className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-primary/15 blur-3xl" />

        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-start">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-gold/25 bg-gold/5">
            <Icon className="size-6 text-gold" aria-hidden="true" />
          </span>
          <div className="space-y-2">
            <p className="font-heading text-[10px] tracking-[0.3em] text-gold uppercase">
              Fase Berikutnya
            </p>
            <h2 className="text-xl font-semibold">{title} sedang disiapkan</h2>
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
              Fondasi akses, tema, dan struktur data sudah siap. Modul ini akan
              dibangun pada fase berikutnya dan belum menerima input apa pun.
            </p>
          </div>
        </div>

        <GoldDivider className="relative my-6" />

        <div className="relative grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-md border border-border/70 bg-background/30 p-4"
            >
              <p className="mb-1 text-sm font-medium text-foreground">
                {feature.title}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {feature.description}
              </p>
            </div>
          ))}
        </div>

        <p className="relative mt-6 border-t border-border/60 pt-4 text-[11px] leading-relaxed text-muted-foreground">
          <span className="font-medium text-gold/90">Kontrol akses:</span>{" "}
          {accessNote}
        </p>
      </section>
    </div>
  );
}