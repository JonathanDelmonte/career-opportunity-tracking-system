import Link from "@/components/ui/link";
import { categoryLabel, shortCategories } from "@/modules/events/categories";
import { placeLabel } from "@/modules/events/places";
import { countdown, FORMAT_LABELS, priceLabel, shownDays, weekdayLabel, whenLabel, zoneLabel } from "@/modules/events/present";
import { eventSourceLabel } from "@/modules/events/registry";
import { hasBegun } from "@/modules/events/saved";
import type { EventListItem as Item } from "@/modules/events/search";
import { cn } from "@/lib/utils";
import { DismissButton, EventRowActions } from "./event-actions";
import { EventBadges } from "./event-badges";
import { EventListItem } from "./event-list";

/** Quantos dias antes a linha passa a dizer "Em 5 dias" em vez de só a data. */
const SOON_DAYS = 7;

export interface RowContext {
  profileId: string;
  timeZone: string;
  now: Date;
  age: number | null;
}

/** Uma linha da lista de eventos: dia à esquerda, o que é, quando, onde e quanto. */
export function EventRow({ event: e, ctx }: { event: Item; ctx: RowContext }) {
  const { profileId, timeZone, now } = ctx;
  const { start } = shownDays(e, timeZone);
  const when = whenLabel(e, timeZone, now);
  const place = e.format === "ONLINE" ? "" : placeLabel(e);
  const where = [place || (e.format === "ONLINE" ? "" : "Local não informado"), e.format ? FORMAT_LABELS[e.format] : ""].filter(Boolean).join(" · ");
  const categories = shortCategories(e.categories).map(categoryLabel).join(", ");
  const near = e.startsAt.getTime() - now.getTime() < SOON_DAYS * 86_400_000 ? countdown(e, timeZone, now) : null;
  const inactive = e.status === "CANCELLED" || e.missingSince !== null;
  // Fora do Brasil, um horário sem dizer de onde é confunde.
  const zone = when.time && when.timeZone && when.timeZone !== timeZone ? ` (${zoneLabel(when.timeZone)})` : "";
  return (
    <EventListItem id={e.id}>
      <div aria-hidden className={cn("flex w-10 shrink-0 flex-col items-center gap-1 pt-0.5", inactive && "opacity-50")}>
        <span className="num text-[22px] font-semibold leading-none text-fg">{start.day}</span>
        <span className="text-[11px] leading-none text-fg-subtle">{weekdayLabel(start)}</span>
      </div>
      <div className="min-w-0 flex-1">
        <Link href={`/eventos/${e.id}`} className={cn("break-words text-[15px] font-semibold leading-snug text-fg hover:text-accent", inactive && "text-fg-muted line-through decoration-fg-subtle")}>
          {e.title}
        </Link>
        {e.isNew ? <span className="ml-2 inline-block size-2 rounded-full bg-accent align-middle" role="img" aria-label="Ainda não visto" /> : null}
        <p className="mt-1 text-[13px] leading-snug text-fg-muted">
          {near ? <span className="font-medium text-accent">{near} · </span> : null}
          {when.days}
          {when.time ? `, ${when.time}${zone}` : ""}
          {where ? ` · ${where}` : ""}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-fg-subtle">
          {[priceLabel(e) ?? "Preço não informado", categories, eventSourceLabel(e.source), e.otherDates ? `mais ${e.otherDates} ${e.otherDates === 1 ? "data" : "datas"}` : ""].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <EventBadges event={e} age={ctx.age} />
        </div>
      </div>
      {e.dismissed ? (
        <DismissButton profileId={profileId} eventId={e.id} dismissed />
      ) : (
        <EventRowActions profileId={profileId} eventId={e.id} title={e.title} status={e.saved?.status ?? null} begun={hasBegun(e, timeZone, now)} url={e.url} />
      )}
    </EventListItem>
  );
}
