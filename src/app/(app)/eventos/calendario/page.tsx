import type { Metadata } from "next";
import Link from "next/link";
import { BellRing, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { calendarPage } from "@/modules/events/calendar";
import { CALENDAR_MODES, calendarHref, MODE_LABELS, parseCalendarParams } from "@/modules/events/calendar-view";
import { CATEGORY_OPTIONS } from "@/modules/events/categories";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { cn } from "@/lib/utils";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";
import { AgendaList, CalendarLegend, DayItems, MonthGrid, WeekGrid } from "@/components/events/calendar-views";
import { RegisterEventLink } from "@/components/events/register-event-link";

export const metadata: Metadata = { title: "Calendário" };
// "Registrar por link" lê a página do evento.
export const maxDuration = 60;

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader title="Calendário" />
        <div className="surface">
          <EmptyState
            icon={<CalendarDays />}
            title="Primeiro, crie um perfil"
            description="Cada pessoa tem o próprio calendário."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const { mode, date } = parseCalendarParams(sp);
  const { window, days, hasSaved } = await calendarPage(profile.id, mode, date);
  const marked = days.filter((d) => !d.outside && d.items.length > 0);
  // No mês corrente, o que já passou não empurra o que vem para baixo.
  const today = days.find((d) => d.today)?.iso;
  const past = today && mode === "mes" ? marked.filter((d) => d.iso < today) : [];
  const ahead = marked.filter((d) => !past.includes(d));
  const isToday = mode === "dia" ? Boolean(days[0]?.today) : days.some((d) => d.today && !d.outside);
  const options = { themes: CATEGORY_OPTIONS.themes.map(({ value, label }) => ({ value, label })), types: CATEGORY_OPTIONS.types.map(({ value, label }) => ({ value, label })) };
  const step = "inline-flex size-10 items-center justify-center rounded-lg text-fg-muted hover:bg-white/[0.06] hover:text-fg sm:size-9";
  const newHref = `/eventos/novo${mode === "dia" ? `?data=${window.anchor}` : ""}`;

  return (
    <>
      <PageHeader
        eyebrow={`Eventos · ${profile.label}`}
        title="Calendário"
        description="Eventos salvos, prazos de inscrição e os compromissos das candidaturas, no seu horário."
        actions={
          <>
            <ButtonLink href="/eventos/calendario/configurar" variant="ghost">
              <BellRing aria-hidden /> Lembretes e assinatura
            </ButtonLink>
            <ButtonLink href={newHref}>
              <CalendarPlus aria-hidden /> Cadastrar
            </ButtonLink>
            <RegisterEventLink profileId={profile.id} profileLabel={profile.label} options={options} />
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {sp.excluido === "1" ? <Notice tone="success">Evento excluído.</Notice> : null}

        <section className="surface overflow-hidden" aria-label={window.title}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2.5 sm:px-4">
            <div className="flex items-center">
              <Link href={calendarHref(mode, window.previous)} prefetch={false} aria-label="Anterior" className={step}>
                <ChevronLeft className="size-5" aria-hidden />
              </Link>
              <Link href={calendarHref(mode, window.next)} prefetch={false} aria-label="Próximo" className={step}>
                <ChevronRight className="size-5" aria-hidden />
              </Link>
            </div>
            <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-fg first-letter:uppercase">{window.title}</h2>
            {isToday ? null : (
              <Link href={calendarHref(mode)} prefetch={false} className={buttonClass("ghost", "sm")}>
                Hoje
              </Link>
            )}
            <nav aria-label="Visão" className="inline-flex rounded-lg border border-line bg-ink-900 p-0.5 max-sm:w-full">
              {CALENDAR_MODES.map((m) => (
                <Link
                  key={m}
                  href={calendarHref(m, date ? window.anchor : null)}
                  aria-current={m === mode ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center justify-center rounded-md px-3 text-[13px] transition-colors max-sm:flex-1 sm:h-7",
                    m === mode ? "bg-white/[0.07] text-fg" : "text-fg-muted hover:text-fg",
                  )}
                >
                  {MODE_LABELS[m]}
                </Link>
              ))}
            </nav>
          </div>

          {mode === "mes" ? <MonthGrid days={days} /> : null}
          {mode === "semana" ? (
            <div className="hidden lg:block">
              <WeekGrid days={days} />
            </div>
          ) : null}

          {mode === "dia" ? (
            days[0]!.items.length ? (
              <DayItems items={days[0]!.items} />
            ) : (
              <EmptyState icon={<CalendarDays />} title="Nada marcado neste dia" />
            )
          ) : (
            <div className={mode === "mes" ? "border-t border-line sm:hidden" : "lg:hidden"}>
              {ahead.length ? <AgendaList days={ahead} /> : <p className="px-4 py-5 text-center text-[13px] text-fg-subtle">{past.length ? "Nada mais neste mês." : mode === "mes" ? "Nada marcado neste mês." : "Nada marcado nesta semana."}</p>}
              {past.length ? (
                <details className="border-t border-line">
                  <summary className="cursor-pointer px-4 py-3 text-[13px] text-fg-subtle hover:text-fg">Dias que já passaram ({past.length})</summary>
                  <AgendaList days={past} />
                </details>
              ) : null}
            </div>
          )}
        </section>

        <CalendarLegend days={days} month={mode === "mes"} />

        {hasSaved ? null : (
          <p className="px-1 text-[13px] leading-relaxed text-fg-subtle">
            Nenhum evento salvo ainda.{" "}
            <Link href="/eventos" className="text-accent hover:underline">
              Procure eventos
            </Link>{" "}
            e salve os que interessam, ou registre um pelo link.
          </p>
        )}
      </div>
    </>
  );
}
