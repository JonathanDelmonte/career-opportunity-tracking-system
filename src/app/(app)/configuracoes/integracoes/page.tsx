import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ChevronRight, CircleCheck, ExternalLink, Mail, MailCheck, Puzzle, TriangleAlert } from "lucide-react";
import { env } from "@/lib/env";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { getEmailSender } from "@/modules/applications/email/service";
import { listConnections } from "@/modules/applications/extension/connections";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { credentialStatus, MAX_DAILY_LIMIT } from "@/modules/search/credentials";
import { schedulerStatus } from "@/modules/search/scheduler";
import { usageToday } from "@/modules/search/usage";
import { parseBoardKey } from "@/modules/sources/boards";
import { SOURCE_INFO, type SourceInfo } from "@/modules/sources/registry";
import { KEYED_SOURCES } from "@/modules/sources/types";
import { Badge } from "@/components/ui/badge";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { SourceCredentialCard, type CredentialView } from "@/components/settings/source-credentials";

export const metadata: Metadata = { title: "Integrações" };

const KIND_LABELS: Record<SourceInfo["kind"], string> = {
  feed: "Feed público",
  board: "Quadro oficial de empresa",
  query: "Busca por palavra-chave",
  private: "Canal privado",
};

const SIGNUP: Record<(typeof KEYED_SOURCES)[number], { url: string; hint: string }> = {
  adzuna: { url: "https://developer.adzuna.com/signup", hint: "Obrigatória. Cadastro gratuito no portal de desenvolvedores da Adzuna (App ID + App Key)." },
  jooble: { url: "https://jooble.org/api/about", hint: "Obrigatória. Peça a chave gratuita no site do Jooble (chega por e-mail; 100 consultas por dia)." },
  himalayas: { url: "https://himalayas.app/api", hint: "Opcional. Com a sua chave, a Himalayas libera mais consultas só para você." },
};

const FUTURE = [
  { name: "Calendário", detail: "Prazos de candidaturas e eventos na sua agenda, conectada por OAuth.", phase: 5, href: "/eventos/calendario" },
  { name: "Caixa de e-mail", detail: "Leitura de respostas de candidaturas somente com autorização explícita, por OAuth — nunca com a sua senha.", phase: 7, href: null },
];

function interval(minutes: number | null) {
  if (!minutes) return "—";
  return minutes >= 60 ? `a cada ${minutes / 60} h` : `a cada ${minutes} min`;
}

export default async function IntegrationsPage() {
  const user = await requireUser();
  const [scheduler, credentials, usage, himalayasGlobal, profiles, activeId] = await Promise.all([
    schedulerStatus(),
    credentialStatus(user.id),
    Promise.all(KEYED_SOURCES.map((s) => usageToday(`${s}:${user.id}`))),
    usageToday("himalayas:global"),
    listProfiles(user.id),
    resolveActiveProfileId(user.id, user.activeProfileId),
  ]);
  const profile = profiles.find((p) => p.id === activeId);
  const [browsers, sender] = profile ? await Promise.all([listConnections(profile.id), getEmailSender(profile.id)]) : [[], null];
  const cronReady = Boolean(env().CRON_SECRET);
  const now = new Date();
  const feeds = new Map(scheduler.feeds.map((f) => [f.key, f]));
  const boards = scheduler.feeds.filter((f) => parseBoardKey(f.key));

  const views: CredentialView[] = KEYED_SOURCES.map((source, i) => {
    const c = credentials[source];
    return {
      source,
      label: SOURCE_INFO[source].label,
      required: SOURCE_INFO[source].apiKey === "required",
      signupUrl: SIGNUP[source].url,
      signupHint: SIGNUP[source].hint,
      defaultLimit: SOURCE_INFO[source].dailyLimit ?? 100,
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
      status: browsers.length ? <Badge tone="success">{browsers.length === 1 ? "Conectada" : `${browsers.length} navegadores`}</Badge> : <Badge>Não conectada</Badge>,
    },
    {
      href: "/configuracoes/integracoes/gmail",
      icon: <MailCheck />,
      title: "Envio pelo Gmail",
      detail: "Manda o currículo pela sua conta quando a vaga pede candidatura por e-mail.",
      status: sender?.status === "ok" ? <Badge tone="success">Conectado</Badge> : sender?.status === "error" ? <Badge tone="danger">Com erro</Badge> : sender ? <Badge tone="warning">Falta terminar</Badge> : <Badge>Não conectado</Badge>,
    },
    {
      href: "/configuracoes/integracoes/alertas",
      icon: <Mail />,
      title: "Alertas de vagas por e-mail",
      detail: "Traz para o Farol as vagas dos alertas que o LinkedIn, a Gupy, o Indeed, a Catho e outros mandam para você.",
      status: null,
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Integrações"
        description="Como as candidaturas saem, de onde vêm as vagas e o que os termos de cada fonte exigem. Chaves de API ficam criptografadas e nunca são exibidas de volta."
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel
          title="No seu navegador e no seu Gmail"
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

        <Panel title="Busca automática" description="O agendador roda a cada 30 minutos: lê as fontes que venceram o intervalo e executa as operações automáticas.">
          {cronReady ? (
            <div className="flex flex-col gap-3 text-[13px] text-fg-muted">
              <p className="flex items-center gap-2 text-fg">
                <CircleCheck className="size-4 text-success" aria-hidden /> Agendador configurado nesta instalação.
              </p>
              <p>
                {scheduler.lastTickAt ? (
                  <>
                    Última rodada: <span className="text-fg">{formatDateTime(scheduler.lastTickAt)}</span> ({formatRelative(scheduler.lastTickAt, now)}).
                    {scheduler.backlog ? " Ficaram operações para a próxima rodada (tempo esgotado)." : ""}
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

        <Panel title="Fontes de vagas" description="Só APIs públicas e quadros oficiais, dentro dos limites de cada uma. Nada de raspagem de sites." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {publicSources.map((s) => {
              const feed = feeds.get(s.key);
              const keyed = (KEYED_SOURCES as readonly string[]).includes(s.key);
              const configured = Boolean(credentials[s.key]);
              return (
                <li key={s.key} className="flex flex-col gap-1.5 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-fg">{s.label}</span>
                    <Badge>{KIND_LABELS[s.kind]}</Badge>
                    {s.kind === "board" ? (
                      <Badge tone="accent">{boards.filter((b) => parseBoardKey(b.key)?.source === s.key).length} acompanhados</Badge>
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
                  <p className="text-xs leading-snug text-fg-subtle">
                    {interval(s.intervalMinutes)}
                    {s.dailyLimit ? ` · até ${s.dailyLimit} consultas por dia${keyed ? (configured ? " (sua chave)" : " (instalação)") : ""}` : ""}
                    {s.key === "himalayas" && !configured ? ` · ${himalayasGlobal} usadas hoje` : ""} · {s.terms}
                  </p>
                  {feed ? (
                    <p className="text-xs text-fg-subtle">
                      {feed.lastSuccessAt ? `Última leitura ${formatRelative(feed.lastSuccessAt, now)} · ${feed.itemCount} vagas` : "Ainda não lida"}
                      {feed.lastStatus && feed.lastStatus !== "ok" && feed.lastError ? <span className="text-warning"> · {feed.lastError}</span> : null}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>

        {boards.length ? (
          <Panel title="Quadros de empresas acompanhados" description="Adicionados nas operações. Cada quadro é lido uma vez por hora e serve a todas as operações que o usam." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {boards.map((b) => (
                <li key={b.key} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                  <span className="text-fg">
                    {b.label ?? parseBoardKey(b.key)?.slug} <span className="text-xs text-fg-subtle">· {SOURCE_INFO[parseBoardKey(b.key)!.source].label}</span>
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {b.lastSuccessAt ? `${b.itemCount} vagas · lido ${formatRelative(b.lastSuccessAt, now)}` : "Ainda não lido"}
                    {b.lastStatus && b.lastStatus !== "ok" && b.lastError ? <span className="text-warning"> · {b.lastError}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-fg">Chaves de API das fontes</h2>
          {views.map((v) => (
            <SourceCredentialCard key={v.source} view={v} />
          ))}
        </div>

        <Panel title="Próximas fases" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {FUTURE.map((i) => (
              <li key={i.name} className="flex items-start gap-3 px-5 py-3.5">
                <CalendarClock className="mt-0.5 size-4 text-fg-subtle" aria-hidden />
                <span className="min-w-0 flex-1">
                  {i.href ? (
                    <Link href={i.href} className="block text-[13px] text-fg hover:text-accent">
                      {i.name}
                    </Link>
                  ) : (
                    <span className="block text-[13px] text-fg">{i.name}</span>
                  )}
                  <span className="mt-0.5 block text-xs leading-relaxed text-fg-subtle">{i.detail}</span>
                </span>
                <Badge>Fase {i.phase}</Badge>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
