import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ArrowRight, Circle, CircleAlert, FileDown, Plus, Upload, UsersRound } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import { placeText } from "@/lib/place";
import { RESUME_LOCALES } from "@/lib/languages";
import { formatDayTime } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { sendingAttention } from "@/modules/applications/attention";
import { upcomingReminders } from "@/modules/applications/reminders";
import { applicationSettings } from "@/modules/applications/settings";
import { applicationOverview } from "@/modules/applications/stats";
import { requireUser } from "@/modules/auth/dal";
import { eventsOverview, upcomingItems } from "@/modules/events/calendar";
import { ITEM_LABELS, itemWhen } from "@/modules/events/calendar-view";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { nextSteps, profileCompleteness } from "@/modules/profiles/completeness";
import { profileNames } from "@/modules/profiles/naming";
import { replyCountLabel } from "@/modules/replies/catalog";
import { pendingReplyCount } from "@/modules/replies/service";
import { TEMPLATE_INFO } from "@/modules/resumes/config";
import { operationsOverview } from "@/modules/operations/service";
import { opportunitySummary } from "@/modules/opportunities/service";
import { monthUsage } from "@/modules/ai/budget";
import { formatUsd } from "@/modules/ai/catalog";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { ActivityList } from "@/components/activity/activity-list";
import { ResumeDownload } from "@/components/resumes/resume-download";

export const metadata: Metadata = { title: "Painel" };

/** Compromissos mostrados na Agenda do painel. */
const AGENDA_MAX = 6;
/** Um compromisso de hoje continua na lista por algumas horas; depois, só se ficou pendente. */
const OVERDUE_MS = 3 * 3_600_000;

type Step = { key: string; label: string; detail: string; href: string; urgent?: boolean };

function Figure({ label, value, detail, href }: { label: string; value: ReactNode; detail?: ReactNode; href: string }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col gap-1.5 bg-ink-900 px-5 py-4 transition-colors hover:bg-ink-850">
      <span className="flex items-center justify-between gap-2 text-[13px] text-fg-subtle">
        {label}
        <ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
      <span className="text-2xl font-semibold leading-none tracking-tight text-fg">{value}</span>
      {detail ? <span className="text-xs text-fg-subtle max-sm:line-clamp-2 sm:truncate">{detail}</span> : null}
    </Link>
  );
}

export default async function DashboardPage() {
  const user = await requireUser();
  const activeId = await resolveActiveProfileId(user.id, user.activeProfileId);
  const now = new Date();

  const [profile, profiles, resumes, recent, opportunities, operations, aiAnalyzed, aiKeys, aiUsage, applications, sending, reminders, sendSettings, events, upcoming, replies] = await Promise.all([
    activeId ? loadProfileAggregate(user.id, activeId) : null,
    prisma.profile.findMany({ where: { userId: user.id }, select: { id: true, label: true } }),
    activeId
      ? prisma.resume.findMany({
          where: { profileId: activeId },
          orderBy: [{ kind: "asc" }, { updatedAt: "desc" }],
          select: {
            id: true,
            title: true,
            kind: true,
            language: true,
            template: true,
            updatedAt: true,
            // Baixado pela pessoa ou usado numa candidatura; primeiro, o download mais recente.
            versions: { where: { OR: [{ origin: "EXPORT" }, { downloadedAt: { not: null } }] }, orderBy: { downloadedAt: { sort: "desc", nulls: "last" } }, take: 1, select: { downloadedAt: true } },
          },
        })
      : [],
    prisma.auditLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, action: true, entityType: true, profileId: true, createdAt: true, metadata: true },
    }),
    activeId ? opportunitySummary(user.id, activeId) : null,
    activeId ? operationsOverview(user.id, activeId) : null,
    activeId ? prisma.opportunityMatch.count({ where: { profileId: activeId, aiScore: { not: null } } }) : 0,
    prisma.aiCredential.findMany({ where: { userId: user.id }, select: { disabledAt: true } }),
    monthUsage(user.id),
    activeId ? applicationOverview(user.id, activeId) : null,
    activeId ? sendingAttention(user.id, activeId) : null,
    activeId ? upcomingReminders(user.id, activeId, 6) : [],
    activeId ? applicationSettings(activeId) : null,
    activeId ? eventsOverview(activeId, now) : null,
    activeId ? upcomingItems(activeId, { now, take: AGENDA_MAX, days: 90 }) : null,
    activeId ? pendingReplyCount(user.id, activeId) : 0,
  ]);
  const profileLabels = new Map(profiles.map((p) => [p.id, p.label]));
  const firstName = user.name.split(/\s+/)[0] ?? user.name;

  if (!profile) {
    return (
      <>
        <PageHeader eyebrow="Visão geral" title={`Olá, ${firstName}`} description="Comece criando um perfil: cada pessoa tem dados, currículos e documentos próprios." />
        <Panel>
          <EmptyState
            icon={<UsersRound />}
            title="Nenhum perfil ainda"
            description="O perfil é a fonte de tudo: currículos, buscas, análises e candidaturas partem dele."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href="/perfis/novo" variant="primary" size="sm">
                  <Plus /> Criar perfil
                </ButtonLink>
              </div>
            }
          />
        </Panel>
      </>
    );
  }

  const completeness = profileCompleteness(profile);
  const main = resumes.find((r) => r.kind === "MASTER");
  const timeZone = sendSettings!.timeZone;
  const { uncertain } = sending!;
  const queued = sending!.forms + sending!.emails + sending!.sending;
  const { awaiting, preparing } = applications!;
  const nextInterview = reminders.find((r) => r.kind === "INTERVIEW" && r.dueAt >= now);
  // O que passou da hora sem ser concluído vem antes; depois, eventos e candidaturas na ordem em que acontecem.
  const agenda = [
    ...reminders
      .filter((r) => r.dueAt.getTime() <= now.getTime() - OVERDUE_MS)
      .map((r) => ({ key: r.id, href: `/candidaturas/${r.application.id}`, title: r.title, when: formatDayTime(r.dueAt, now, timeZone), detail: [r.application.title, r.application.company].filter(Boolean).join(" · "), late: true })),
    ...upcoming!.items.map((i) => ({ key: i.key, href: i.href, title: i.title, when: itemWhen(i, timeZone, now), detail: [i.kind === "event" ? "" : ITEM_LABELS[i.kind], i.place].filter(Boolean).join(" · "), late: false })),
  ].slice(0, AGENDA_MAX);

  const steps: Step[] = [];
  if (replies)
    steps.push({
      key: "replies",
      label: replyCountLabel(replies),
      detail: "Confira a mensagem para atualizar a etapa e marcar a entrevista.",
      href: "/candidaturas",
      urgent: true,
    });
  if (uncertain.length)
    steps.push({
      key: "uncertain",
      label: uncertain.length === 1 ? `Confirmar se a candidatura saiu: ${uncertain[0]!.title}` : `Confirmar se ${uncertain.length} candidaturas saíram`,
      detail: "O site não mostrou a confirmação do envio, e o Farol não tenta de novo sozinho.",
      href: uncertain.length === 1 ? `/candidaturas/${uncertain[0]!.id}` : "/candidaturas",
      urgent: true,
    });
  if (awaiting)
    steps.push({
      key: "awaiting",
      label: awaiting === 1 ? "Conferir e aprovar 1 candidatura" : `Conferir e aprovar ${awaiting} candidaturas`,
      detail: "Os documentos e as respostas estão prontos; falta a sua aprovação.",
      href: "/candidaturas",
      urgent: true,
    });
  steps.push(
    ...nextSteps(completeness.items)
      .slice(0, 3)
      .map((i) => ({ key: i.key, label: i.label, detail: i.why, href: i.href, urgent: i.urgent })),
  );
  if (!user.totpEnabled)
    steps.push({
      key: "2fa",
      label: "Verificação em duas etapas",
      detail: "Protege a conta e os dados dos perfis mesmo se a senha vazar.",
      href: "/configuracoes/seguranca",
    });
  if (main && main.versions.length === 0)
    steps.push({
      key: "export",
      label: "Conferir e baixar o currículo principal",
      detail: "Veja a prévia e baixe em PDF ou Word. Cada arquivo baixado fica guardado como uma versão.",
      href: `/curriculos/${main.id}`,
    });

  const { name, nickname } = profileNames({ label: profile.label, fullName: profile.personal?.fullName });
  const about = [
    nickname,
    profile.age !== null ? `${profile.age} anos` : null,
    placeText(profile.personal && { city: profile.personal.city, state: profile.personal.state, country: profile.personal.countryOfResidence }),
    `${completeness.score}% preenchido`,
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        eyebrow="Visão geral"
        title={`Olá, ${firstName}`}
        description={
          <>
            Perfil ativo: <span className="text-fg">{name}</span>
            {about.length ? ` · ${about.join(" · ")}` : null}
          </>
        }
        actions={
          <ButtonLink href={`/perfis/${profile.id}`} size="sm">
            Abrir perfil
          </ButtonLink>
        }
      />

      <section aria-label="Resumo" className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        <Figure
          label="Vagas não vistas"
          value={opportunities?.unseen ?? 0}
          href="/oportunidades"
          detail={
            opportunities?.eligibleNew
              ? `${opportunities.eligibleNew} sem impedimento`
              : opportunities?.saved
                ? `${opportunities.saved} salvas`
                : "Nenhuma vaga nova"
          }
        />
        <Figure
          label="Em preparação"
          value={preparing}
          href={preparing ? "/candidaturas?situacao=preparar" : "/candidaturas"}
          detail={awaiting ? `${awaiting} para aprovar` : queued ? `${queued} na fila de envio` : preparing ? "Faltam documentos ou respostas" : "Nenhuma candidatura"}
        />
        <Figure
          label="Candidaturas enviadas"
          value={applications!.sentTotal}
          href={applications!.inProgress ? "/candidaturas?situacao=andamento" : "/candidaturas"}
          detail={applications!.inProgress ? `${applications!.inProgress} em andamento` : "Nenhuma em andamento"}
        />
        <Figure
          label="Entrevistas"
          value={applications!.interviewTotal}
          href={nextInterview ? `/candidaturas/${nextInterview.application.id}` : "/candidaturas?ver=numeros"}
          detail={nextInterview ? `próxima ${formatDayTime(nextInterview.dueAt, now, timeZone)}` : "Nenhuma marcada"}
        />
        <Figure
          label="Eventos encontrados"
          value={events!.found}
          href="/eventos"
          detail={events!.unseen ? `${events!.unseen} ${events!.unseen === 1 ? "novo" : "novos"}` : events!.found ? "Todos vistos" : "Procure ou crie uma operação"}
        />
        <Figure label="Próximos eventos" value={events!.saved} href="/eventos/calendario" detail={events!.next ? `${events!.next.when}: ${events!.next.title}` : "Nenhum salvo"} />
        <Figure
          label="Operações automáticas"
          value={operations?.active ?? 0}
          href="/operacoes"
          detail={
            operations?.active
              ? operations.nextRunAt && operations.nextRunAt > now
                ? `próxima ${formatRelative(operations.nextRunAt, now)}`
                : "na próxima rodada do agendador"
              : operations?.paused
                ? `${operations.paused} ${operations.paused === 1 ? "pausada ou manual" : "pausadas ou manuais"}`
                : "Nenhuma operação"
          }
        />
        <Figure
          label="Vagas analisadas pela IA"
          value={aiAnalyzed}
          href="/configuracoes/provedores-ia"
          detail={
            aiKeys.some((k) => !k.disabledAt)
              ? `${formatUsd(aiUsage.spentMicroUsd)} de ${formatUsd(aiUsage.limitMicroUsd)} neste mês`
              : aiKeys.length
                ? "Provedores de IA pausados"
                : "Configure um provedor (há opção gratuita)"
          }
        />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Próximos passos" description="O que espera por você nas candidaturas, no perfil e na conta.">
            {steps.length ? (
              <ol className="flex flex-col divide-y divide-line">
                {steps.slice(0, 5).map((s) => (
                  <li key={s.key} className="py-3.5 first:pt-0 last:pb-0">
                    <Link href={s.href} className="group flex items-start gap-3">
                      {s.urgent ? (
                        <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                      ) : (
                        <Circle className="mt-0.5 size-4 shrink-0 text-fg-subtle group-hover:text-accent" aria-hidden />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-fg">{s.label}</span>
                        <span className="block text-xs leading-5 text-fg-subtle">{s.detail}</span>
                      </span>
                      <ArrowRight className="mt-0.5 size-4 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-fg-muted">Tudo em dia: perfil completo, conta protegida e currículo exportado.</p>
            )}
          </Panel>

          <Panel
            title="Currículos do perfil"
            description="Montados com os dados do perfil: mudou lá, muda aqui."
            actions={
              <ButtonLink href="/curriculos/importar" size="sm" variant="ghost">
                <Upload /> Importar
              </ButtonLink>
            }
            bodyClassName="p-0"
          >
            {resumes.length ? (
              <ul className="divide-y divide-line">
                {resumes.slice(0, 4).map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <Link href={`/curriculos/${r.id}`} className="text-sm font-medium text-fg hover:text-accent">
                        {r.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {r.kind === "MASTER" ? <Badge tone="accent">Principal</Badge> : null}
                        <Badge>{RESUME_LOCALES.find((l) => l.value === r.language)?.label ?? r.language}</Badge>
                        <Badge>{TEMPLATE_INFO[r.template].label}</Badge>
                        <span className="text-[11px] text-fg-subtle">
                          editado {formatRelative(r.updatedAt, now)}
                          {r.versions[0]?.downloadedAt ? ` · baixado ${formatRelative(r.versions[0].downloadedAt, now)}` : " · ainda não baixado"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <ResumeDownload
                        resumeId={r.id}
                        format="pdf"
                        icon={<FileDown aria-hidden />}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg [&_svg]:size-4"
                      >
                        PDF
                      </ResumeDownload>
                      <ButtonLink href={`/curriculos/${r.id}`} size="sm">
                        Abrir
                      </ButtonLink>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-fg-muted">Este perfil ainda não tem currículos.</p>
            )}
            {resumes.length > 4 ? (
              <div className="border-t border-line px-5 py-3">
                <Link href="/curriculos" className="text-[13px] text-fg-muted hover:text-fg">
                  Ver todos os {resumes.length} currículos
                </Link>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {agenda.length ? (
            <Panel
              title="Agenda"
              actions={
                <Link href="/eventos/calendario" className="text-[13px] text-fg-muted hover:text-fg">
                  Ver calendário
                </Link>
              }
              bodyClassName="p-0"
            >
              <ul className="divide-y divide-line">
                {agenda.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} className="block px-5 py-3 hover:bg-white/[0.02]">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-[13px] text-fg">{i.title}</span>
                        <span className={cn("shrink-0 text-xs", i.late ? "text-warning" : "text-fg-subtle")}>{i.when}</span>
                      </span>
                      {i.detail ? <span className="mt-0.5 block truncate text-xs text-fg-subtle">{i.detail}</span> : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel
            title="Atividade recente"
            actions={
              <Link href="/atividades" className="text-[13px] text-fg-muted hover:text-fg">
                Ver tudo
              </Link>
            }
          >
            {recent.length ? (
              <ActivityList entries={recent} profileLabels={profileLabels} now={now} />
            ) : (
              <p className="text-[13px] text-fg-muted">Nenhuma atividade registrada.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
