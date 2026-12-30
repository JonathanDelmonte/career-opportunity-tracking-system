import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { BellRing, CalendarDays, CalendarSync, ChevronRight, CircleCheck, ExternalLink, Mail, MailCheck, MailSearch, Puzzle, TriangleAlert } from "lucide-react";
import { env } from "@/lib/env";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { alertsStatus } from "@/modules/alerts/service";
import { getEmailSender } from "@/modules/applications/email/service";
import { listConnections } from "@/modules/applications/extension/connections";
import { EXTENSION_VERSION } from "@/modules/applications/extension/protocol";
import { requireUser } from "@/modules/auth/dal";
import { calendarPage, CALENDARS } from "@/modules/calendars/catalog";
import { calendarStatuses } from "@/modules/calendars/service";
import { listAgendas } from "@/modules/events/agendas";
import { OPENAGENDA_PREFIX } from "@/modules/events/feeds";
import { EVENT_SOURCE_INFO, type EventSourceInfo } from "@/modules/events/registry";
import { getCalendarFeed } from "@/modules/events/subscription";
import { MARKET_DATASETS } from "@/modules/market/datasets";
import { marketReading } from "@/modules/market/source-status";
import { CHANNEL_LABELS, CHANNELS } from "@/modules/notifications/catalog";
import { noticeState } from "@/modules/notifications/settings";
import { OAUTH_PROVIDERS, type OAuthProvider } from "@/modules/oauth/catalog";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { REPLIES_PAGE } from "@/modules/replies/catalog";
import { mailboxViews } from "@/modules/replies/mailboxes";
import { credentialStatus, keyedInfo, MAX_DAILY_LIMIT } from "@/modules/search/credentials";
import { sourceHistory, successText } from "@/modules/operations/service";
import { feedReadings, lastRound } from "@/modules/search/scheduler";
import { usageToday } from "@/modules/search/usage";
import { parseBoardKey } from "@/modules/sources/boards";
import { SOURCE_INFO, type SourceInfo } from "@/modules/sources/registry";
import { KEYED_SOURCES, QUERY_SOURCES } from "@/modules/sources/types";
import { Badge } from "@/components/ui/badge";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { AlertsStatusBadge } from "@/components/settings/alerts-status-badge";
import { CalendarStatusBadge } from "@/components/settings/calendar-status-badge";
import { MailboxStatusBadge } from "@/components/settings/mailbox-status-badge";
import { SourceCredentialCard, type CredentialView } from "@/components/settings/source-credentials";

export const metadata: Metadata = { title: "Integrações" };

const KIND_LABELS: Record<SourceInfo["kind"], string> = {
  feed: "Feed público",
  board: "Quadro oficial de empresa",
  query: "Busca por palavra-chave",
  private: "Canal privado",
};

type Signup = Pick<CredentialView, "required" | "withoutKey" | "unit" | "limitHint"> & { url: string; hint: string };
const SIGNUP: Record<(typeof KEYED_SOURCES)[number], Signup> = {
  adzuna: { required: true, url: "https://developer.adzuna.com/signup", hint: "Vagas. Cadastro gratuito no portal de desenvolvedores da Adzuna (App ID + App Key)." },
  jooble: { required: true, url: "https://jooble.org/api/about", hint: "Vagas. Peça a chave gratuita no site do Jooble (chega por e-mail; 100 consultas por dia)." },
  himalayas: {
    required: false,
    url: "https://himalayas.app/api",
    hint: "Vagas. Com a sua chave, a Himalayas libera mais consultas só para você.",
    withoutKey: "Sem chave, a Himalayas funciona com um limite menor, dividido por toda a instalação.",
  },
  tavily: {
    required: false,
    url: "https://app.tavily.com/",
    hint: "Busca de eventos na web. O plano gratuito dá 1.000 créditos por mês, sem cartão, e cada busca gasta 1.",
    withoutKey: "Sem chave, os eventos vêm só das listas e agendas públicas. A Tavily recebe o texto da busca (tema, lugar e período), nada do seu perfil, e pode usá-lo para melhorar os serviços dela.",
    unit: "buscas",
    limitHint: "Uma trava do Farol, para uma operação não gastar os créditos do mês de uma vez.",
  },
};

/** Buscas que funcionam sem chave: a cota do dia é dividida por toda a instalação. */
const SHARED_QUOTA = QUERY_SOURCES.filter((s) => SOURCE_INFO[s].apiKey !== "required");

const EVENT_KIND_LABELS: Record<EventSourceInfo["kind"], string> = { feed: "Lista pública", query: "Busca por tema e lugar", agenda: "Agenda", private: "Só do seu perfil" };

/** O que muda entre as duas agendas, antes de a pessoa abrir a página. */
const CALENDAR_DETAILS: Record<OAuthProvider, string> = {
  google: "Grava os eventos salvos num calendário separado, na sua conta. O que muda no Farol muda lá em segundos.",
  microsoft: "O mesmo, na conta da Microsoft. Para cadastrar o aplicativo de login, ela exige uma conta do Azure.",
};

/** Quem publica as estatísticas de mercado. A conta sobre as próprias vagas fica de fora. */
const MARKET_PROVIDERS = [...new Set(Object.values(MARKET_DATASETS).flatMap((d) => (d.mode === "own" ? [] : [d.provider])))];

function interval(minutes: number | null) {
  if (!minutes) return "—";
  if (minutes === 24 * 60) return "uma vez por dia";
  return minutes >= 60 ? `a cada ${minutes / 60} h` : `a cada ${minutes} min`;
}

/** O que se sabe da fonte: última leitura, quantidade, em quantas buscas ela respondeu e o erro atual. */
function SourceReading({ parts, error }: { parts: (string | null | undefined)[]; error?: string | null }) {
  const text = parts.filter(Boolean).join(" · ");
  if (!text && !error) return null;
  return (
    <p className="text-xs text-fg-subtle first-letter:uppercase">
      {text}
      {error ? <span className="text-warning">{text ? " · " : ""}{error}</span> : null}
    </p>
  );
}

export default async function IntegrationsPage() {
  const user = await requireUser();
  const [round, readings, history, credentials, usage, shared, profiles, activeId, market, notices] = await Promise.all([
    lastRound(),
    feedReadings(),
    sourceHistory(user.id),
    credentialStatus(user.id),
    Promise.all(KEYED_SOURCES.map((s) => usageToday(`${s}:${user.id}`))),
    Promise.all(SHARED_QUOTA.map((s) => usageToday(`${s}:global`))),
    listProfiles(user.id),
    resolveActiveProfileId(user.id, user.activeProfileId),
    marketReading(),
    noticeState(user.id),
  ]);
  const profile = profiles.find((p) => p.id === activeId);
  const [browsers, sender, alerts, calendarFeed, agendas, calendars, mailboxes] = profile
    ? await Promise.all([listConnections(profile.id), getEmailSender(profile.id), alertsStatus(profile.id), getCalendarFeed(profile.id), listAgendas(profile.id), calendarStatuses(profile.id), mailboxViews(profile.id)])
    : [[], null, null, null, [], {}, {}];
  const cronReady = Boolean(env().CRON_SECRET);
  const now = new Date();
  const feeds = new Map(readings.map((f) => [f.key, f]));
  const boards = readings.filter((f) => parseBoardKey(f.key));

  const views: CredentialView[] = KEYED_SOURCES.map((source, i) => {
    const c = credentials[source];
    const { url, hint, ...texts } = SIGNUP[source];
    const { label, dailyLimit } = keyedInfo(source);
    return {
      source,
      label,
      ...texts,
      signupUrl: url,
      signupHint: hint,
      defaultLimit: dailyLimit,
      maxLimit: MAX_DAILY_LIMIT[source],
      usedToday: usage[i] ?? 0,
      status: c
        ? {
            hint: c.hint,
            dailyLimit: c.dailyLimit,
            host: c.settings.host,
            lastStatus: c.lastStatus,
            lastError: c.lastError,
            checkedAt: c.lastCheckedAt?.toISOString() ?? null,
          }
        : null,
    };
  });

  const publicSources = Object.values(SOURCE_INFO).filter((s) => s.kind !== "private");
  // Conexões do perfil ativo: cada perfil tem as suas.
  const ways = [
    {
      href: "/configuracoes/integracoes/extensao",
      icon: <Puzzle />,
      title: "Extensão do navegador",
      detail: "Preenche o formulário da vaga no seu Chrome ou Edge e para antes do Enviar.",
      status: browsers.length ? (
        <>
          <Badge tone="success">{browsers.length === 1 ? "Conectada" : `${browsers.length} navegadores`}</Badge>
          {browsers.some((b) => b.version && b.version !== EXTENSION_VERSION) ? <Badge tone="warning">Há uma versão nova</Badge> : null}
        </>
      ) : (
        <Badge>Não conectada</Badge>
      ),
    },
    {
      href: "/configuracoes/integracoes/gmail",
      icon: <MailCheck />,
      title: "Envio pelo Gmail",
      detail: "Manda o currículo pela sua conta quando a vaga pede candidatura por e-mail.",
      status: sender?.status === "ok" ? <Badge tone="success">Conectado</Badge> : sender?.status === "error" ? <Badge tone="danger">Com erro</Badge> : sender ? <Badge tone="warning">Falta terminar</Badge> : <Badge>Não conectado</Badge>,
    },
    {
      href: REPLIES_PAGE,
      icon: <MailSearch />,
      title: "Respostas das empresas",
      detail: "Reconhece no Gmail ou no Outlook as confirmações, os convites e as negativas das suas candidaturas. Você confere cada uma.",
      status: OAUTH_PROVIDERS.some((p) => mailboxes[p]) ? OAUTH_PROVIDERS.map((p) => mailboxes[p] && <MailboxStatusBadge key={p} provider={p} status={mailboxes[p].status} named />) : <Badge>Não ligado</Badge>,
    },
    {
      href: "/configuracoes/integracoes/alertas",
      icon: <Mail />,
      title: "Alertas de vagas por e-mail",
      detail: "Traz para o Farol as vagas dos alertas que o LinkedIn, a Gupy, o Indeed, a Catho e outros mandam para você.",
      status: <AlertsStatusBadge status={alerts} />,
    },
    ...OAUTH_PROVIDERS.map((p) => ({ href: calendarPage(p), icon: <CalendarSync />, title: CALENDARS[p].label, detail: CALENDAR_DETAILS[p], status: <CalendarStatusBadge status={calendars[p]} /> })),
    {
      href: "/eventos/calendario/configurar",
      icon: <CalendarDays />,
      title: "Assinatura do calendário",
      detail: "Sem conectar conta: um endereço privado que o Google Agenda, o Outlook e o celular leem sozinhos, no ritmo de cada um.",
      status: calendarFeed ? <Badge tone="success">Endereço criado</Badge> : <Badge>Não criado</Badge>,
    },
    {
      href: "/configuracoes/notificacoes",
      icon: <BellRing />,
      title: "Avisos no celular, no e-mail e no Telegram",
      detail: "Vagas novas, entrevistas, lembretes e problemas fora do Farol, nos horários e assuntos que você escolher.",
      status: notices.available.size ? <Badge tone="success">{CHANNELS.filter((c) => notices.available.has(c)).map((c) => CHANNEL_LABELS[c]).join(", ")}</Badge> : <Badge>Desligados</Badge>,
    },
  ];

  /** O que cada fonte de eventos leu por último, nesta instalação ou nas agendas deste perfil. */
  const eventReading = (key: EventSourceInfo["key"]): { text: string | null; error: string | null } => {
    if (key === "web") return { text: null, error: null };
    if (key === "meetup" || key === "ics") {
      const mine = agendas.filter((a) => a.kind === key);
      return { text: mine.length ? `${mine.length} ${mine.length === 1 ? "acompanhada" : "acompanhadas"} por ${profile?.label}` : "Nenhuma acompanhada neste perfil", error: null };
    }
    const rows = readings.filter((f) => f.key === key || f.key.startsWith(key === "openagenda" ? OPENAGENDA_PREFIX : `${key}:`));
    const last = rows.filter((f) => f.lastSuccessAt).sort((a, b) => b.lastSuccessAt!.getTime() - a.lastSuccessAt!.getTime())[0];
    const failed = rows.length > 0 && rows.every((f) => f.lastStatus !== null && f.lastStatus !== "ok") ? rows[0]!.lastError : null;
    if (!last) return { text: "Ainda não lida", error: failed };
    const stores = rows.reduce((n, f) => n + f.itemCount, 0);
    const amount = key === "luma" ? `${rows.length} ${rows.length === 1 ? "cidade" : "cidades"}` : key === "sebrae" ? `${rows.length} ${rows.length === 1 ? "estado" : "estados"}, ${stores} ${stores === 1 ? "evento" : "eventos"} por vir` : key === "openagenda" ? `${rows.length} ${rows.length === 1 ? "consulta guardada" : "consultas guardadas"}` : `${last.itemCount} eventos por vir`;
    return { text: `Última leitura ${formatRelative(last.lastSuccessAt!, now)} · ${amount}`, error: failed };
  };

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Integrações"
        description="Como as candidaturas saem, de onde vêm as vagas, os eventos e as estatísticas e o que os termos de cada fonte exigem. Chaves de API ficam criptografadas e nunca são exibidas de volta."
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel
          title="Nas suas contas e nos seus aparelhos"
          description={`O que age com a sua conta, com a sua autorização e sem as suas senhas${profile ? `. Perfil ativo: ${profile.label}` : ""}.`}
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-line">
            {ways.map((w) => (
              <li key={w.href}>
                <Link href={w.href} className="group flex items-start gap-3 px-5 py-4 hover:bg-white/[0.02]">
                  <span className="mt-0.5 text-fg-subtle [&_svg]:size-4" aria-hidden>
                    {w.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                      {w.title} {w.status}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">{w.detail}</span>
                  </span>
                  <ChevronRight className="mt-0.5 size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Busca automática" description="O agendador roda a cada 30 minutos: lê as fontes que venceram o intervalo, executa as operações automáticas e manda os lembretes.">
          {cronReady ? (
            <div className="flex flex-col gap-3 text-[13px] text-fg-muted">
              <p className="flex items-center gap-2 text-fg">
                <CircleCheck className="size-4 text-success" aria-hidden /> Agendador configurado nesta instalação.
              </p>
              <p>
                {round.at ? (
                  <>
                    Última rodada: <span className="text-fg">{formatDateTime(round.at)}</span> ({formatRelative(round.at, now)}).
                    {round.backlog ? " Ficaram operações para a próxima rodada (tempo esgotado)." : ""}
                  </>
                ) : (
                  "Nenhuma rodada registrada ainda. Em produção, a Vercel chama o agendador a cada 30 minutos (vercel.json → schedules)."
                )}
              </p>
              <p className="text-xs text-fg-subtle">
                Plano gratuito da Vercel: rodadas a cada 30 minutos somam cerca de 1.440 por mês, abaixo do limite de 5.000. Sem a Vercel, o mesmo endereço pode ser
                chamado pelo GitHub Actions ou pelo cron-job.org (veja docs/10-implantacao-gratuita.md).
              </p>
            </div>
          ) : (
            <Notice tone="warning" icon={<TriangleAlert />} title="Agendador desativado: falta a variável CRON_SECRET">
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>
                  Gere um segredo com <code className="text-fg">npm run keys:generate</code> (linha CRON_SECRET).
                </li>
                <li>Na Vercel: Settings › Environment Variables › CRON_SECRET, só em Production.</li>
                <li>Faça um novo deploy. A partir daí as buscas rodam a cada 30 minutos.</li>
              </ol>
              <p className="mt-2">
                No computador, rode <code className="text-fg">npm run search:tick</code> para uma rodada manual. Enquanto isso, “Buscar agora” funciona em cada operação.
              </p>
            </Notice>
          )}
        </Panel>

        <Panel title="Fontes de vagas" description="Só APIs públicas, quadros oficiais de empresas e páginas que o próprio site libera para leitura automática, dentro dos limites de cada um." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {publicSources.map((s) => {
              const feed = feeds.get(s.key);
              const past = history.get(s.key);
              const keyed = (KEYED_SOURCES as readonly string[]).includes(s.key);
              const configured = Boolean(credentials[s.key]);
              const sharedIndex = configured ? -1 : (SHARED_QUOTA as readonly string[]).indexOf(s.key);
              return (
                <li key={s.key} className="flex flex-col gap-1.5 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-fg">{s.label}</span>
                    <Badge>{KIND_LABELS[s.kind]}</Badge>
                    {s.kind === "board" ? (
                      <Badge tone="accent">{pluralize(boards.filter((b) => parseBoardKey(b.key)?.source === s.key).length, "acompanhado", "acompanhados")}</Badge>
                    ) : keyed ? (
                      configured ? (
                        <Badge tone="success">Chave cadastrada</Badge>
                      ) : s.apiKey === "required" ? (
                        <Badge tone="warning">Precisa de chave</Badge>
                      ) : (
                        <Badge tone="success">Ativa sem chave</Badge>
                      )
                    ) : (
                      <Badge tone="success">Ativa</Badge>
                    )}
                    {s.docsUrl ? (
                      <a href={s.docsUrl} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg">
                        Termos e documentação <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : null}
                  </div>
                  <p className="text-[13px] leading-snug text-fg-muted">{s.coverage}</p>
                  <p className="text-xs leading-snug text-fg-subtle first-letter:uppercase">
                    {interval(s.intervalMinutes)}
                    {s.dailyLimit ? ` · até ${s.dailyLimit} ${s.kind === "feed" ? "leituras" : "consultas"} por dia${s.kind === "query" ? (configured ? " (sua chave)" : " (instalação)") : ""}` : ""}
                    {sharedIndex >= 0 ? ` · ${shared[sharedIndex]} ${shared[sharedIndex] === 1 ? "usada" : "usadas"} hoje` : ""} · {s.terms}
                  </p>
                  <SourceReading
                    parts={[
                      feed ? (feed.lastSuccessAt ? `Última leitura ${formatRelative(feed.lastSuccessAt, now)} · ${pluralize(feed.itemCount, "vaga", "vagas")}` : "Ainda não lida") : null,
                      feed?.note,
                      s.kind === "query" && past ? `Última consulta ${formatRelative(past.lastAt, now)} · ${pluralize(past.last.fetched, "vaga recebida", "vagas recebidas")}` : null,
                      past ? successText(past) : null,
                    ]}
                    error={feed ? (feed.lastStatus !== "ok" ? feed.lastError : null) : past && past.last.status !== "ok" && past.last.status !== "partial" ? past.last.message : null}
                  />
                </li>
              );
            })}
          </ul>
        </Panel>

        {boards.length ? (
          <Panel title="Quadros de empresas acompanhados" description="Adicionados nas operações. Cada quadro é lido no intervalo do sistema dele, de 1 a 3 horas, e serve a todas as operações que o usam." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {boards.map((b) => (
                <li key={b.key} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                  <span className="text-fg">
                    {b.label ?? parseBoardKey(b.key)?.slug} <span className="text-xs text-fg-subtle">· {SOURCE_INFO[parseBoardKey(b.key)!.source].label}</span>
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {b.lastSuccessAt ? `${b.itemCount} vagas · lido ${formatRelative(b.lastSuccessAt, now)}` : "Ainda não lido"}
                    {b.note ? ` · ${b.note}` : ""}
                    {b.lastStatus && b.lastStatus !== "ok" && b.lastError ? <span className="text-warning"> · {b.lastError}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <Panel title="Fontes de eventos" description="Listas e agendas públicas, cada uma com os seus termos. Sympla, Even3, Eventbrite e Doity não oferecem busca para outros programas: deles, o Farol lê só a página que você registrar pelo link." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {Object.values(EVENT_SOURCE_INFO)
              .filter((s) => s.kind !== "private")
              .map((s) => {
                const reading = eventReading(s.key);
                const past = history.get(s.key);
                return (
                  <li key={s.key} className="flex flex-col gap-1.5 px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-fg">{s.label}</span>
                      <Badge>{EVENT_KIND_LABELS[s.kind]}</Badge>
                      {s.key === "web" ? credentials.tavily ? <Badge tone="success">Chave cadastrada</Badge> : <Badge>Opcional, com chave</Badge> : <Badge tone="success">Ativa</Badge>}
                      {s.docsUrl ?? s.site ? (
                        <a href={(s.docsUrl ?? s.site) as string} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg">
                          {s.docsUrl ? "Termos e documentação" : "Site"} <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : null}
                    </div>
                    <p className="text-[13px] leading-snug text-fg-muted">{s.coverage}</p>
                    <p className="text-xs leading-snug text-fg-subtle first-letter:uppercase">
                      {s.key === "web" ? "" : `${interval(s.intervalMinutes)} · `}
                      {s.terms}
                    </p>
                    <SourceReading parts={[reading.text, past ? successText(past) : null]} error={reading.error} />
                  </li>
                );
              })}
          </ul>
          <p className="border-t border-line px-5 py-3 text-[13px] text-fg-subtle">
            Para acompanhar um grupo do Meetup, uma cidade do Luma ou um calendário .ics, use{" "}
            <Link href="/eventos/agendas" className="text-accent hover:underline">
              Agendas
            </Link>
            .
          </p>
        </Panel>

        <Panel
          title="Estatísticas de mercado"
          description="De onde vêm os números da Inteligência de mercado. Todas as leituras são públicas e sem chave, e nada do seu perfil sai do Farol."
          actions={
            <Link href="/inteligencia/fontes" className="text-[13px] text-fg-muted hover:text-fg">
              Ver cada fonte
            </Link>
          }
        >
          <p className="text-[13px] leading-snug text-fg-muted">{MARKET_PROVIDERS.join(", ")}.</p>
          <p className="mt-2 text-xs text-fg-subtle">
            {market.lastReadAt ? `${market.read} de ${market.total} conjuntos de dados lidos · última leitura ${formatRelative(market.lastReadAt, now)}` : "Ainda não lidas: a leitura começa na próxima rodada do agendador ou quando alguém abre a Inteligência."}
          </p>
          {market.failing.length ? <p className="mt-1 text-xs text-warning">Falha na última tentativa: {market.failing.join(", ")}.</p> : null}
        </Panel>

        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-fg">Chaves de API das fontes</h2>
          {views.map((v) => (
            <SourceCredentialCard key={v.source} view={v} />
          ))}
        </div>
      </div>
    </>
  );
}
