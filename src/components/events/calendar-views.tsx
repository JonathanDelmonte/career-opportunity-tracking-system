import Link from "next/link";
import { calendarHref, ITEM_LABELS, longDay, type CalendarDay, type CalendarDayItem, type CalendarItemKind } from "@/modules/events/calendar-view";
import { SAVED_STATUS_LABELS, STATUS_LABELS } from "@/modules/events/present";
import { cn } from "@/lib/utils";

/** As três visões do calendário. No celular, mês e semana viram uma grade de pontos com a lista dos dias embaixo. */

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
/** Compromissos escritos dentro de um dia do mês; os outros ficam atrás de "mais N". */
const PER_CELL = 3;

const DOTS: Record<CalendarItemKind, string> = { event: "bg-accent", deadline: "bg-warning", interview: "bg-blue", task: "bg-blue", follow_up: "bg-blue" };

const isOff = (i: CalendarDayItem) => i.status === "CANCELLED";
/** O horário só vale no primeiro dia de um evento de vários. */
const timeOf = (i: CalendarDayItem) => (i.part && i.part.index > 1 ? null : i.time);

function Dot({ item, className }: { item: CalendarDayItem; className?: string }) {
  return <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", isOff(item) ? "bg-fg-subtle/50" : DOTS[item.kind], className)} />;
}

/** O que é o compromisso, além do título: situação, prazo, entrevista. */
function describe(i: CalendarDayItem): string {
  const parts = [
    i.kind === "event" ? (i.saved ? SAVED_STATUS_LABELS[i.saved] : "") : ITEM_LABELS[i.kind],
    i.status && i.status !== "SCHEDULED" ? STATUS_LABELS[i.status] : "",
    i.part ? `dia ${i.part.index} de ${i.part.total}` : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

function DayNumber({ day, className }: { day: CalendarDay; className?: string }) {
  return (
    <span
      className={cn(
        "num inline-flex size-7 items-center justify-center rounded-full text-[13px]",
        day.today ? "bg-accent font-semibold text-ink-950" : day.outside ? "text-fg-subtle/60" : "text-fg-muted",
        className,
      )}
    >
      {day.day}
    </span>
  );
}

/** Interesse, inscrição ou presença marcados: ganha um fundo na grade do mês. */
const isMarked = (item: CalendarDayItem) => item.kind === "event" && item.saved !== "SAVED" && !isOff(item);

const countLabel = (n: number) => (n === 0 ? "nada marcado" : n === 1 ? "1 compromisso" : `${n} compromissos`);

function CellItem({ item }: { item: CalendarDayItem }) {
  const time = timeOf(item);
  return (
    <Link
      href={item.href}
      prefetch={false}
      title={[item.title, describe(item)].filter(Boolean).join(" · ")}
      className={cn("flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-[3px] text-xs leading-4 text-fg-muted hover:bg-white/[0.06] hover:text-fg", isMarked(item) && "bg-accent/[0.08] text-fg")}
    >
      <Dot item={item} />
      {time ? <span className="num shrink-0 text-fg-subtle">{time.slice(0, 5)}</span> : null}
      <span className={cn("min-w-0 truncate", isOff(item) && "line-through")}>{item.title}</span>
      {item.kind === "event" ? null : <span className="sr-only">({ITEM_LABELS[item.kind]})</span>}
    </Link>
  );
}

/** Grade do mês. */
export function MonthGrid({ days }: { days: CalendarDay[] }) {
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          {WEEKDAYS.map((w) => (
            <th key={w} scope="col" className="border-b border-line py-2 text-xs font-medium text-fg-subtle">
              {w}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]!.iso} className="border-b border-line last:border-0">
            {week.map((d) => (
              <td key={d.iso} className={cn("h-14 border-r border-line p-0 align-top last:border-0 sm:h-[7.5rem]", d.outside && "bg-white/[0.012]")}>
                {/* No celular, o dia inteiro é o botão; no computador, só o número. */}
                <Link
                  href={calendarHref("dia", d.iso)}
                  prefetch={false}
                  aria-current={d.today ? "date" : undefined}
                  aria-label={`${longDay(d.iso)}, ${countLabel(d.items.length)}`}
                  className="flex h-full flex-col items-center gap-1 pt-1 hover:bg-white/[0.03] sm:m-1 sm:h-auto sm:w-7 sm:rounded-full sm:pt-0 sm:hover:bg-white/[0.08]"
                >
                  <DayNumber day={d} />
                  <span className="flex gap-1 sm:hidden">
                    {d.items.slice(0, 3).map((i) => (
                      <Dot key={i.key} item={i} />
                    ))}
                  </span>
                </Link>
                {d.items.length ? (
                  <ul className={cn("hidden flex-col gap-px px-1 pb-1 sm:flex", d.outside && "opacity-60")}>
                    {d.items.slice(0, d.items.length > PER_CELL ? PER_CELL - 1 : PER_CELL).map((i) => (
                      <li key={i.key}>
                        <CellItem item={i} />
                      </li>
                    ))}
                    {d.items.length > PER_CELL ? (
                      <li>
                        <Link href={calendarHref("dia", d.iso)} prefetch={false} className="block rounded-md px-1.5 py-[3px] text-xs text-fg-subtle hover:bg-white/[0.06] hover:text-fg">
                          mais {d.items.length - PER_CELL + 1}
                        </Link>
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** As sete colunas da semana, no computador. */
export function WeekGrid({ days }: { days: CalendarDay[] }) {
  return (
    <ol className="grid grid-cols-7 divide-x divide-line">
      {days.map((d) => (
        <li key={d.iso} className="flex min-h-80 min-w-0 flex-col">
          <Link
            href={calendarHref("dia", d.iso)}
            prefetch={false}
            aria-current={d.today ? "date" : undefined}
            aria-label={`${longDay(d.iso)}, ${countLabel(d.items.length)}`}
            className="flex flex-col items-center gap-1 border-b border-line py-2 hover:bg-white/[0.03]"
          >
            <span className="text-xs text-fg-subtle">{WEEKDAYS[d.weekday]}</span>
            <DayNumber day={d} />
          </Link>
          <ul className="flex flex-col gap-1 p-1.5">
            {d.items.map((i) => {
              const time = timeOf(i);
              return (
                <li key={i.key}>
                  <Link href={i.href} prefetch={false} className="flex flex-col gap-0.5 rounded-lg px-2 py-1.5 hover:bg-white/[0.06]">
                    <span className="flex items-center gap-1.5 text-[11px] leading-4 text-fg-subtle">
                      <Dot item={i} />
                      <span className="num truncate">{time ?? (i.part ? `dia ${i.part.index} de ${i.part.total}` : "dia todo")}</span>
                    </span>
                    <span className={cn("line-clamp-3 break-words text-xs leading-snug text-fg", isOff(i) && "text-fg-subtle line-through")}>{i.title}</span>
                    {i.kind === "event" ? null : <span className="text-[11px] leading-4 text-fg-subtle">{ITEM_LABELS[i.kind]}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

/** Lista dos compromissos de um dia, com horário, lugar e situação. */
export function DayItems({ items }: { items: CalendarDayItem[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((i) => {
        const time = timeOf(i);
        return (
          <li key={i.key}>
            <Link href={i.href} className="flex gap-3 px-4 py-3 hover:bg-white/[0.02] sm:gap-5 sm:px-5">
              <span className="num w-[4.5rem] shrink-0 pt-px text-[13px] leading-5 text-fg-muted">
                {time ? (
                  <>
                    <span className="block text-fg">{time.slice(0, 5)}</span>
                    {time.length > 5 ? <span className="block text-xs text-fg-subtle">{time.slice(6)}</span> : null}
                  </>
                ) : (
                  "Dia todo"
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start gap-2">
                  <Dot item={i} className="mt-[7px]" />
                  <span className={cn("min-w-0 break-words text-sm font-medium leading-5 text-fg", isOff(i) && "text-fg-subtle line-through")}>{i.title}</span>
                </span>
                <span className="mt-0.5 block pl-3.5 text-[13px] leading-snug text-fg-subtle">{[describe(i), i.place, i.localTime].filter(Boolean).join(" · ")}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Dias com algum compromisso, um abaixo do outro: é a leitura do mês e da semana no celular. */
export function AgendaList({ days }: { days: CalendarDay[] }) {
  return (
    <ol className="flex flex-col divide-y divide-line">
      {days.map((d) => (
        <li key={d.iso}>
          <h3 className={cn("px-4 pt-3 text-xs font-medium", d.today ? "text-accent" : "text-fg-subtle")}>
            {d.today ? "Hoje, " : ""}
            {longDay(d.iso).replace(/ de \d{4}$/, "")}
          </h3>
          <DayItems items={d.items} />
        </li>
      ))}
    </ol>
  );
}

/** O que cada cor de ponto quer dizer. Só entra o que aparece no período. */
export function CalendarLegend({ days, month }: { days: CalendarDay[]; month: boolean }) {
  const kinds = new Set(days.flatMap((d) => d.items.map((i) => (i.kind === "event" || i.kind === "deadline" ? i.kind : "application"))));
  // O fundo só existe na grade do mês, e no celular ela mostra só os pontos.
  const marked = month && days.some((d) => d.items.some(isMarked));
  if (kinds.size < 2 && !marked) return null;
  const rows = [
    { kind: "event", label: "Evento", dot: DOTS.event },
    { kind: "deadline", label: "Fim das inscrições", dot: DOTS.deadline },
    { kind: "application", label: "Candidaturas: entrevistas e tarefas", dot: DOTS.interview },
  ] as const;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-fg-subtle">
      {rows
        .filter((r) => kinds.has(r.kind))
        .map((r) => (
          <li key={r.kind} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-1.5 rounded-full", r.dot)} />
            {r.label}
          </li>
        ))}
      {marked ? (
        <li className="hidden items-center gap-1.5 sm:flex">
          <span aria-hidden className="h-3 w-5 rounded-sm bg-accent/[0.16]" />
          Com interesse ou inscrição
        </li>
      ) : null}
    </ul>
  );
}
