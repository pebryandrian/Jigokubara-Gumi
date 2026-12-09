import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-3 border-b border-border/70 pb-6">
        <Skeleton className="h-3 w-28 bg-gold/10" />
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>

      <Skeleton className="h-52 w-full rounded-xl border border-border/60 bg-card/50" />

      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-44 w-full rounded-xl border border-border/60 bg-card/50" />
        <Skeleton className="h-44 w-full rounded-xl border border-border/60 bg-card/50" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Skeleton className="h-64 w-full rounded-xl border border-border/60 bg-card/50" />
        <Skeleton className="h-64 w-full rounded-xl border border-border/60 bg-card/50" />
      </div>
    </div>
  );
}