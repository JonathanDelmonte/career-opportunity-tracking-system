import { formatDateTime } from "@/lib/dates";
import { ACTOR_LABELS, type Actor } from "@/modules/applications/events";
import type { ApplicationDetail } from "@/modules/applications/service";
import { cn } from "@/lib/utils";
import { Panel } from "@/components/ui/layout";

type Event = ApplicationDetail["events"][number];

const RECENT = 6;
const DOTS: Record<string, string> = { sent: "bg-success", error: "bg-danger", queue: "bg-accent", stage: "bg-blue", reply: "bg-accent" };

function Items({ events, timeZone }: { events: Event[]; timeZone: string }) {
  return events.map((e) => (
    <li key={e.id} className="relative pb-4 pl-5 last:pb-0">
      <span aria-hidden className={cn("absolute left-0 top-1.5 size-2 rounded-full", DOTS[e.kind] ?? "bg-ink-500")} />
      <p className="break-words text-[13px] leading-snug text-fg">{e.summary}</p>
      <p className="mt-0.5 text-xs text-fg-subtle">
        {formatDateTime(e.createdAt, "pt-BR", timeZone)} · {ACTOR_LABELS[e.actor as Actor] ?? e.actor}
      </p>
    </li>
  ));
}

/** Tudo o que aconteceu com a candidatura, do mais novo para o mais antigo. */
export function Timeline({ events, timeZone }: { events: Event[]; timeZone: string }) {
  const [recent, older] = [events.slice(0, RECENT), events.slice(RECENT)];
  return (
    <Panel title="Histórico">
      <ol>
        <Items events={recent} timeZone={timeZone} />
      </ol>
      {older.length ? (
        <details className="mt-4 border-t border-line pt-3">
          <summary className="inline-flex cursor-pointer rounded-md text-[13px] text-fg-muted hover:text-fg">
            Ver mais {older.length} {older.length === 1 ? "registro" : "registros"}
          </summary>
          <ol className="mt-4">
            <Items events={older} timeZone={timeZone} />
          </ol>
        </details>
      ) : null}
    </Panel>
  );
}
