import "server-only";

import { createClient } from "@/lib/supabase/server";
import { endOfDayWib, parseDateParam, startOfDayWib } from "@/lib/dates";
import type { ActivityLog } from "@/types";

export interface ActivityLogPage {
  items: ActivityLog[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
  error?: string;
}

export interface ActivityLogFilters {
  /** Kode aksi, mis. `order.approve`. */
  action?: string;
  /** Nama entitas, mis. `orders`. */
  entity?: string;
  /** Awal rentang tanggal (YYYY-MM-DD, WIB), inklusif. */
  from?: string;
  /** Akhir rentang tanggal (YYYY-MM-DD, WIB), inklusif. */
  to?: string;
  perPage?: number;
}

export async function getActivityLogs(
  page: number,
  options: ActivityLogFilters = {}
): Promise<ActivityLogPage> {
  const supabase = await createClient();
  const safePage = Math.max(1, page);
  const perPage = options.perPage ?? 20;
  const offset = (safePage - 1) * perPage;

  let query = supabase
    .from("activity_logs")
    .select(
      "id, actor_id, action, entity, entity_id, before, after, created_at",
      { count: "exact" }
    );

  if (options.action) query = query.eq("action", options.action);
  if (options.entity) query = query.eq("entity", options.entity);

  const start = parseDateParam(options.from);
  const end = parseDateParam(options.to);
  if (start) query = query.gte("created_at", startOfDayWib(start));
  if (end) query = query.lte("created_at", endOfDayWib(end));

  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .range(offset, offset + perPage - 1);

  if (error) {
    return {
      items: [],
      total: 0,
      page: safePage,
      perPage,
      totalPages: 0,
      error:
        "Audit log tidak dapat dibaca. Akses ditolak atau koneksi database bermasalah.",
    };
  }

  const logs = (data ?? []) as ActivityLog[];
  const actorIds = Array.from(
    new Set(logs.map((log) => log.actor_id).filter((id): id is string => !!id))
  );

  let actors = new Map<string, { ic_name: string; username: string }>();

  if (actorIds.length > 0) {
    const { data: profiles } = await supabase
      .from("active_member_directory")
      .select("id, ic_name, username")
      .in("id", actorIds);

    actors = new Map(
      ((profiles ?? []) as { id: string; ic_name: string; username: string }[]).map(
        (profile) => [
          profile.id,
          { ic_name: profile.ic_name, username: profile.username },
        ]
      )
    );
  }

  const items = logs.map((log) => ({
    ...log,
    actor: log.actor_id ? actors.get(log.actor_id) ?? null : null,
  }));

  return {
    items,
    total: count ?? 0,
    page: safePage,
    perPage,
    totalPages: Math.max(1, Math.ceil((count ?? 0) / perPage)),
  };
}
