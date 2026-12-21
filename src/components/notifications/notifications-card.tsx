import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  HandCoins,
  Hammer,
  Handshake,
  ShoppingBag,
  XCircle,
} from "lucide-react";
import { MarkSeenButton } from "@/components/notifications/mark-seen-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/utils";
import type {
  MemberNotification,
  NotificationKind,
} from "@/services/notifications";

const KIND_ICON: Record<NotificationKind, typeof Bell> = {
  order: ShoppingBag,
  crafting: Hammer,
  deposit: HandCoins,
  business: Handshake,
};

interface NotificationsCardProps {
  items: MemberNotification[];
  unread: number;
}

export function NotificationsCard({ items, unread }: NotificationsCardProps) {
  return (
    <Card className="surface-panel border-gold/15">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-md border border-gold/20 bg-gold/5">
            <Bell className="size-4 text-gold" />
          </span>
          <div>
            <CardTitle className="text-sm">Pemberitahuan</CardTitle>
            <p className="text-xs text-muted-foreground">
              Keputusan peninjau atas pengajuanmu.
            </p>
          </div>
        </div>
        <MarkSeenButton unread={unread} />
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <EmptyState icon={Bell} compact title="Belum ada pemberitahuan" />
        ) : (
          <ul className="divide-y divide-border/60">
            {items.map((item) => {
              const Icon = KIND_ICON[item.kind];
              const approved = item.tone === "approved";
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className={`-mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-accent/50 ${
                      item.unread ? "bg-gold/[0.05]" : ""
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border ${
                        approved
                          ? "border-status-approved/30 bg-status-approved/10 text-status-approved"
                          : "border-status-rejected/30 bg-status-rejected/10 text-status-rejected"
                      }`}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-medium ${
                            item.unread ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {item.title}
                        </span>
                        {item.unread ? (
                          <span
                            className="size-1.5 shrink-0 rounded-full bg-gold"
                            aria-label="Belum dibaca"
                          />
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {item.body}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                        {approved ? (
                          <CheckCircle2 className="size-3 text-status-approved" />
                        ) : (
                          <XCircle className="size-3 text-status-rejected" />
                        )}
                        {formatDateTime(item.at)}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
