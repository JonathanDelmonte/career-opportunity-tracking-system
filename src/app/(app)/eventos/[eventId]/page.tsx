import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound, redirect } from "next/navigation";
import { CalendarClock, CalendarPlus, CalendarX2, ChevronLeft, ExternalLink, Info, TriangleAlert } from "lucide-react";
import { calculateAge, DEFAULT_TIME_ZONE, formatDate, formatDateTime, formatDay, formatRelative } from "@/lib/dates";
import { countryName } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { formatDayTime, sameDay, toLocalInput, zonedParts } from "@/lib/timezone";
import { requireUser } from "@/modules/auth/dal";
import { CALENDARS } from "@/modules/calendars/catalog";
import { calendarStatuses } from "@/modules/calendars/service";
import { categoryLabel, cleanCategories } from "@/modules/events/categories";
import { changeLabel, changeSentence, type ChangeKind, type EventChangeData } from "@/modules/events/diff";
import { googleCalendarLink, outlookCalendarLink } from "@/modules/events/ical/write";
import { fullPlace, stateName } from "@/modules/events/places";
import { countdown, FORMAT_LABELS, isConfirmed, missingText, priceLabel, whenLabel, whenText, zoneLabel } from "@/modules/events/present";
import { isEditable } from "@/modules/events/private";
import { EVENT_SOURCE_INFO, eventSourceLabel, isPageSource, sourceInText, type EventSourceInfo } from "@/modules/events/registry";
import { ruleLabel } from "@/modules/events/reminder-plan";
import { eventDetail, hasBegun, markEventSeen, type EventDetail } from "@/modules/events/saved";
import { calendarPrefs, profileTimeZone } from "@/modules/events/settings";
import { eventAsEntry } from "@/modules/events/subscription";
import { OAUTH_PROVIDERS } from "@/modules/oauth/catalog";
import { listProfiles, NotFoundError, resolveActiveProfileId } from "@/modules/profiles/access";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { DownloadLink } from "@/components/ui/download-link";
import { DefinitionList, Notice, Panel } from "@/components/ui/layout";
import { DismissButton, EventStatusButtons } from "@/components/events/event-actions";
import { EventBadges } from "@/components/events/event-badges";
import { EventNotes } from "@/components/events/event-notes";
import { EventReminders } from "@/components/events/event-reminders";
import { OwnEventActions } from "@/components/events/own-event-actions";

export const metadata: Metadata = { title: "Evento" };
// "Conferir a página agora" lê um site de fora.
export const maxDuration = 60;

const NOT_INFORMED = <span className="text-fg-subtle">Não informado</span>;
const linkText = (url: string) => {
  const { hostname, pathname } = new URL(url);
  const text = hostname.replace(/^www\./, "") + (pathname === "/" ? "" : pathname);
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
};

function OutLink({ href, children }: { href: string; children?: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1 text-accent hover:underline">
      <span className="min-w-0 break-all">{children ?? linkText(href)}</span>
      <ExternalLink className="size-3.5 shrink-0" aria-hidden />
    </a>
  );
}

/** Mudanças do evento e das outras fontes em que ele aparece, da mais nova para a mais antiga. */
function historyOf(event: EventDetail["event"]) {
  const all = [...event.changes.map((c) => ({ ...c, source: event.source })), ...event.duplicates.flatMap((d) => d.changes.map((c) => ({ ...c, source: d.source })))];
  return all.sort((a, b) => b.detectedAt.getTime() - a.detectedAt.getTime()).slice(0, 20);
}

export default async function EventPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ registrado?: string }> }) {
  const [{ eventId }, { registrado }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const now = new Date();
  // O link de um aviso ou de um calendário pode ser de outro perfil da conta: o evento registrado por ele só ele vê.
  let detail: EventDetail | null = null;
  let profile: (typeof profiles)[number] | undefined;
  for (const p of [...profiles].sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId))) {
    try {
      detail = await eventDetail(p.id, eventId, now);
      profile = p;
      break;
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  }
  if (!detail || !profile) notFound();
  const { event: e, saved, match, otherDates, operations } = detail;
  if (e.id !== eventId) redirect(`/eventos/${e.id}${registrado ? `?registrado=${encodeURIComponent(registrado)}` : ""}`);
  await markEventSeen(profile.id, e.id, now);

  const [timeZone, prefs, entry, calendars] = await Promise.all([profileTimeZone(profile.id), calendarPrefs(profile.id), eventAsEntry(profile.id, e.id, now), calendarStatuses(profile.id)]);
  // Agendas em que o Farol já grava os eventos salvos: o link delas criaria um segundo compromisso.
  const direct = OAUTH_PROVIDERS.filter((p) => calendars[p] === "ok" || calendars[p] === "failing");
  const when = whenLabel(e, timeZone, now);
  const zone = when.time && when.timeZone && when.timeZone !== timeZone ? ` (${zoneLabel(when.timeZone)})` : "";
  const over = e.lastsUntil <= now;
  const begun = hasBegun(e, timeZone, now);
  const age = profile.personal?.birthDate ? calculateAge(profile.personal.birthDate) : null;
  const own = isEditable(e);
  const info = (EVENT_SOURCE_INFO as Record<string, EventSourceInfo>)[e.source];
  const price = priceLabel(e);
  const place = fullPlace(e);
  const mainUrl = e.url ?? e.registrationUrl;
  const history = historyOf(e);
  const deadlineOver = e.registrationDeadline !== null && e.registrationDeadline <= now;
  const several = Number(/^varias-(\d{1,3})$/.exec(registrado ?? "")?.[1] ?? 0);

  const details = [
    { label: "Data", value: when.days },
    { label: "Horário", value: when.time ? `${when.time}${zone}${when.yours ? ` · ${when.yours}` : ""}` : NOT_INFORMED },
    { label: "Modalidade", value: e.format ? FORMAT_LABELS[e.format] : NOT_INFORMED },
    ...(e.format === "ONLINE"
      ? []
      : [
          { label: "Local", value: [e.venue, e.address].filter(Boolean).join(", ") || NOT_INFORMED },
          { label: "Cidade", value: e.city ? (e.countryCode === "BR" && e.region ? `${e.city}, ${e.region}` : e.city) : e.countryCode === "BR" && e.region ? stateName(e.region) : NOT_INFORMED },
          { label: "País", value: e.countryCode ? countryName(e.countryCode) : NOT_INFORMED },
        ]),
    { label: "Preço", value: price ? `${price}${e.priceText && e.priceText !== price ? ` · ${e.priceText}` : ""}` : (e.priceText ?? NOT_INFORMED) },
    { label: "Categorias", value: cleanCategories(e.categories).map(categoryLabel).join(", ") || "Sem categoria" },
    { label: "Organizador", value: e.organizer ?? NOT_INFORMED },
    { label: "Público-alvo", value: e.audience ?? NOT_INFORMED },
    { label: "Requisitos", value: e.requirements ?? NOT_INFORMED },
    { label: "Idade mínima", value: e.minAge ? `${e.minAge} anos${e.maxAge ? `, até ${e.maxAge}` : ""}` : e.maxAge ? `Até ${e.maxAge} anos` : NOT_INFORMED },
    ...(e.language ? [{ label: "Idioma", value: languageName(e.language).replace(/^./, (c) => c.toUpperCase()) }] : []),
    { label: "Página oficial", value: e.url ? <OutLink href={e.url} /> : NOT_INFORMED },
    { label: "Link de inscrição", value: e.registrationUrl ? e.registrationUrl === e.url ? "Na página oficial" : <OutLink href={e.registrationUrl} /> : NOT_INFORMED },
    { label: "Inscrições até", value: e.registrationDeadline ? `${formatDateTime(e.registrationDeadline, "pt-BR", timeZone)}${deadlineOver ? " (encerradas)" : ""}` : NOT_INFORMED },
    ...(e.cfpEndsAt && e.cfpEndsAt > now ? [{ label: "Chamada de palestras", value: <>Até {formatDate(e.cfpEndsAt, "pt-BR", e.timeZone ?? DEFAULT_TIME_ZONE)}{e.cfpUrl ? <> · <OutLink href={e.cfpUrl}>enviar proposta</OutLink></> : null}</> }] : []),
    { label: "Última verificação", value: `${formatDateTime(e.checkedAt, "pt-BR", timeZone)} (${formatRelative(e.checkedAt, now)})` },
    { label: "Encontrado", value: `${formatDay(match?.firstMatchedAt ?? e.firstSeenAt)}${operations.length ? ` por ${operations.map((o) => o.name).join(", ")}` : ""}` },
  ];

  const reminders = saved?.reminders.filter((r) => !r.notifiedAt && r.remindAt > now) ?? [];
  const chosen = (kind: string) => (saved?.reminders ?? []).filter((r) => r.kind === kind && r.lead !== null).map((r) => r.lead!);
  const selected = saved?.defaultReminders
    ? { days: prefs.leadDays, minutes: [], deadline: prefs.deadlineLeadDays, dates: [] }
    : { days: chosen("DAYS"), minutes: chosen("MINUTES"), deadline: chosen("DEADLINE"), dates: (saved?.reminders ?? []).filter((r) => r.kind === "DATE" && r.remindAt > now).map((r) => toLocalInput(r.remindAt, timeZone)) };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <Link href={saved ? "/eventos/calendario" : "/eventos"} className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
          <ChevronLeft className="size-4" aria-hidden /> {saved ? "Calendário" : "Eventos"} · {profile.label}
        </Link>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{e.title}</h1>
            <p className="mt-2 text-[15px] leading-snug text-fg">
              {when.days}
              {when.time ? `, ${when.time}${zone}` : ""}
              <span className="text-fg-subtle"> · {countdown(e, timeZone, now)}</span>
            </p>
            {when.yours ? <p className="mt-0.5 text-[13px] text-fg-subtle">{when.yours}</p> : null}
            <p className="mt-1 text-sm text-fg-muted">{e.format === "ONLINE" ? "Online" : (place ?? "Local não informado")}</p>
          </div>
          {mainUrl ? (
            <a href={mainUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary", "md", "shrink-0 self-start")}>
              Abrir a página <ExternalLink aria-hidden />
            </a>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <EventBadges event={e} age={age} />
        </div>
      </div>

      {registrado === "1" ? <Notice tone="success">Evento registrado e salvo no calendário, com os lembretes padrão do perfil.</Notice> : null}
      {registrado === "existente" ? <Notice tone="success">O Farol já conhecia este evento. Ele está salvo no calendário do perfil.</Notice> : null}
      {several ? (
        <Notice tone="accent" icon={<Info />}>
          A página tem {several} datas ou eventos, e o Farol registrou o próximo. Para outro, abra a página dele e registre o link.
        </Notice>
      ) : null}
      {e.status === "CANCELLED" ? (
        <Notice tone="danger" icon={<CalendarX2 />} title="O evento foi cancelado">
          {own && e.source !== "link" ? "Foi você quem marcou assim." : `É o que informa ${isPageSource(e.source) ? "a página dele" : sourceInText(e.source)}.`} Confira na página oficial antes de mudar seus planos.
        </Notice>
      ) : e.status === "POSTPONED" ? (
        <Notice tone="warning" icon={<CalendarClock />} title="O evento foi adiado">
          A data mostrada pode não valer mais. Confira na página oficial.
        </Notice>
      ) : null}
      {e.missingSince ? (
        <Notice tone="warning" icon={<TriangleAlert />} title={isPageSource(e.source) ? "A página do evento saiu do ar" : `O evento não aparece mais ${sourceInText(e.source, "n")}`}>
          Isso não quer dizer que ele foi cancelado. Confira com a organização{e.lastSeenAt ? `: a última vez que ele apareceu foi em ${formatDay(e.lastSeenAt)}` : ""}.
        </Notice>
      ) : null}
      {!over && e.status === "SCHEDULED" && !e.missingSince && !isConfirmed(e) ? (
        <Notice icon={<Info />}>
          Falta {missingText(e.missing)}. {e.missing.includes("check") ? "Os dados foram lidos por IA numa página da web: confira com ela antes de confiar." : "Confira na página do evento antes de se programar."}
        </Notice>
      ) : null}
      {e.minAge !== null && age !== null && age < e.minAge ? (
        <Notice tone="warning" icon={<TriangleAlert />} title={`O evento é a partir de ${e.minAge} anos`}>
          {profile.label} tem {age}. Alguns eventos aceitam menores com o responsável: pergunte à organização antes de se inscrever.
        </Notice>
      ) : null}

      <Panel
        title={saved ? "No seu calendário" : "Quer acompanhar?"}
        description={saved ? undefined : "Salve para ter lembretes e saber se algo mudar: cancelamento, horário ou local."}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start gap-2">
            <EventStatusButtons profileId={profile.id} eventId={e.id} status={saved?.status ?? null} begun={begun} />
            {saved ? null : <DismissButton profileId={profile.id} eventId={e.id} dismissed={Boolean(match?.dismissedAt)} />}
          </div>
          {saved ? (
            <>
              {over ? null : (
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] text-fg-muted">
                    {reminders.length ? (
                      <>
                        Próximo lembrete: <span className="text-fg">{formatDayTime(reminders[0]!.remindAt, now, timeZone)}</span>
                        <span className="text-fg-subtle"> ({ruleLabel(reminders[0]!).toLowerCase()})</span>
                        {reminders.length > 1 ? `, e mais ${reminders.length - 1}` : ""}.
                      </>
                    ) : e.status === "CANCELLED" ? (
                      "Os lembretes estão parados porque o evento foi cancelado."
                    ) : (
                      "Nenhum lembrete por vir."
                    )}
                  </p>
                  <Disclosure title="Lembretes deste evento" summary={saved.defaultReminders ? "Usando os lembretes padrão do perfil" : "Escolhidos só para este evento"}>
                    <EventReminders
                      profileId={profile.id}
                      eventId={e.id}
                      selected={selected}
                      custom={!saved.defaultReminders}
                      timed={!e.allDay}
                      hasDeadline={e.registrationDeadline !== null && !deadlineOver}
                    />
                  </Disclosure>
                </div>
              )}
              <EventNotes profileId={profile.id} eventId={e.id} notes={saved.notes ?? ""} />
            </>
          ) : null}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <Panel title="Detalhes">
          <DefinitionList items={details} />
        </Panel>
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Descrição" description={e.description && e.source !== "manual" && !own ? "Texto da fonte, que pode estar resumido." : undefined}>
            {e.description ? (
              <div className="max-h-[32rem] overflow-y-auto whitespace-pre-line break-words text-[13px] leading-relaxed text-fg-muted">{e.description}</div>
            ) : (
              <p className="text-[13px] text-fg-subtle">{own ? "Sem descrição." : "A fonte não informa. Veja na página oficial."}</p>
            )}
          </Panel>
          {over ? null : (
            <Panel
              title="Adicionar a outro calendário"
              description={
                direct.length
                  ? `${saved ? "Este evento já vai sozinho" : "Se você salvar, este evento vai sozinho"} para o ${direct.map((p) => CALENDARS[p].label).join(" e o ")}. Aqui, você leva uma cópia para outro lugar.`
                  : "Leva uma cópia deste evento. Para acompanhar as mudanças, grave direto na sua agenda ou use o endereço de assinatura."
              }
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {direct.includes("google") ? null : (
                    <a href={googleCalendarLink(entry)} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary", "sm")}>
                      <CalendarPlus aria-hidden /> Google Agenda
                    </a>
                  )}
                  {direct.includes("microsoft") ? null : (
                    <a href={outlookCalendarLink(entry)} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary", "sm")}>
                      <CalendarPlus aria-hidden /> Outlook
                    </a>
                  )}
                  <DownloadLink href={`/api/v1/eventos/exportar?perfil=${profile.id}&evento=${e.id}`} className={buttonClass("secondary", "sm")}>
                    Arquivo .ics
                  </DownloadLink>
                </div>
                <p className="text-[13px] leading-relaxed text-fg-subtle">
                  {direct.includes("microsoft") ? null : "O link do Outlook pede que você já esteja com a sua conta Microsoft aberta no navegador. "}
                  <Link href="/eventos/calendario/configurar" className="text-accent hover:underline">
                    Gravar direto ou assinar
                  </Link>
                </p>
              </div>
            </Panel>
          )}
        </div>
      </div>

      {own ? (
        <Panel title="Evento registrado por você" description={ownNote(e)}>
          <OwnEventActions eventId={e.id} canCheck={e.source === "link"} needsConfirm={e.missing.includes("check")} />
        </Panel>
      ) : null}

      {otherDates.length ? (
        <Panel title="Outras datas" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {otherDates.map((d) => (
              <li key={d.id}>
                <Link href={`/eventos/${d.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-[13px] text-fg-muted hover:bg-white/[0.02] hover:text-fg">
                  <span>{whenText(d, timeZone, now)}</span>
                  <span className="text-xs text-fg-subtle">{d.status === "CANCELLED" ? "Cancelado" : d.soldOut ? "Esgotado" : d.saved.length ? "Salvo" : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {history.length ? (
        <Panel title="O que mudou" description="Mudanças vistas nas fontes desde que o evento entrou no Farol.">
          <ul className="flex flex-col gap-3">
            {history.map((c) => {
              const change: EventChangeData = { kind: c.kind as ChangeKind, before: c.before, after: c.after };
              return (
                <li key={c.id} className="text-[13px] leading-relaxed">
                  <span className="font-medium text-fg">{changeLabel(change, c.source)}</span>
                  <span className="text-fg-subtle"> · {formatDateTime(c.detectedAt, "pt-BR", timeZone)}</span>
                  <span className="block text-fg-muted">{changeSentence(change, c.source)}</span>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}

      {e.duplicates.length ? (
        <Panel title="Também publicado em" description="O mesmo evento apareceu em outras fontes; aqui ele aparece uma vez só." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {e.duplicates.map((d) => {
              const url = d.url ?? d.sourceUrl;
              const otherDay = !sameDay(zonedParts(d.startsAt, timeZone), zonedParts(e.startsAt, timeZone));
              return (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]">
                  <span className="min-w-0">
                    <span className="text-fg">{eventSourceLabel(d.source)}</span>
                    <span className="block truncate text-xs text-fg-subtle">
                      {[otherDay ? whenText({ ...d, format: e.format }, timeZone, now) : d.title, d.missingSince ? "saiu desta fonte" : `conferido ${formatRelative(d.checkedAt, now)}`].join(" · ")}
                    </span>
                  </span>
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("ghost", "sm")}>
                      Abrir <ExternalLink aria-hidden />
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}

      <p className="px-1 text-xs leading-relaxed text-fg-subtle">
        {info?.attribution ?? eventSourceLabel(e.source)}
        {info?.site ? (
          <>
            {" · "}
            <a href={info.site} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-fg hover:underline">
              {linkText(info.site)}
            </a>
          </>
        ) : null}
        {info?.license ? (
          <>
            {" · Licença "}
            <a href={info.license.url} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-fg hover:underline">
              {info.license.label}
            </a>
          </>
        ) : null}
        {e.sourceUrl && e.sourceUrl !== e.url ? (
          <>
            {" · "}
            <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-fg hover:underline">
              ver na fonte
            </a>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** De onde vêm os dados de um evento do próprio perfil e como eles se mantêm em dia. */
function ownNote(e: EventDetail["event"]): string {
  if (e.source === "manual") return "Só este perfil vê. Os dados são os que você informou.";
  if (e.source === "web") return "Só este perfil vê. A IA leu os dados numa página achada pela busca na web.";
  if (e.checkError) return `Só este perfil vê. Na última conferência: ${e.checkError}`;
  return e.nextCheckAt ? "Só este perfil vê. O Farol confere a página uma vez por dia e avisa se algo mudar." : "Só este perfil vê. O Farol não confere este site sozinho: use “Conferir a página agora”.";
}
