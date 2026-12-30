import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ExternalLink, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime, formatDay } from "@/lib/dates";
import { documentLocale, RESUME_LOCALES } from "@/lib/languages";
import { formatDayTime, toLocalInput } from "@/lib/timezone";
import { RECOMMENDATION_LABELS, type Recommendation } from "@/modules/ai/analysis/scoring";
import { aiAccess } from "@/modules/ai/consent";
import { latestTasks, latestTasksForMatch } from "@/modules/ai/queue";
import { draftableKeys, officialForm } from "@/modules/applications/answers";
import { findApplicationEmail, platformOf } from "@/modules/applications/channel";
import { minorWithoutGuardian } from "@/modules/applications/consent";
import { loadEmailDraft } from "@/modules/applications/email/draft";
import { getEmailSender } from "@/modules/applications/email/service";
import { listConnections } from "@/modules/applications/extension/connections";
import { LEAD_OPTIONS, isReminderKind } from "@/modules/applications/reminder-kinds";
import { getApplication, NOTES_MAX, type ApplicationDetail } from "@/modules/applications/service";
import { isInProgress, isPreparing, STAGE_LABELS, STAGE_TONES } from "@/modules/applications/stages";
import { approvalProblem, expireLeases, sendingStatus } from "@/modules/applications/submissions";
import { copyTexts } from "@/modules/applications/texts";
import { requireUser } from "@/modules/auth/dal";
import { ELIGIBILITY_LABELS, sourceName } from "@/modules/opportunities/present";
import { NotFoundError } from "@/modules/profiles/access";
import { hasMailbox } from "@/modules/replies/mailboxes";
import { repliesOf, replyTargets } from "@/modules/replies/service";
import { companyKey } from "@/modules/sources/normalize";
import { CoverLetterForm, TailoredResumeForm } from "@/components/ai/request-forms";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { isActive, pendingTask, TaskStatusLine } from "@/components/ai/task-status";
import { Answers } from "@/components/applications/answers";
import { DocumentsForm, type DocumentOption } from "@/components/applications/documents";
import { ApplicationOptions, Notes } from "@/components/applications/notes";
import { Reminders, type ReminderView } from "@/components/applications/reminders";
import { CompanyReplies, PendingReplies } from "@/components/applications/replies";
import { SendPanel, type SendPanelData } from "@/components/applications/send-panel";
import { SentRecord } from "@/components/applications/sent-record";
import { StagePicker } from "@/components/applications/stage-change";
import { Timeline } from "@/components/applications/timeline";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { DefinitionList, Notice, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Candidatura" };
// Documentos, rascunhos e e-mails pedidos nesta página ficam prontos logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

const LOCALE_LABEL = new Map<string, string>(RESUME_LOCALES.map((l) => [l.value, l.label]));

function reminderView(r: ApplicationDetail["reminders"][number], now: Date, timeZone: string): ReminderView {
  const lead = (r.dueAt.getTime() - r.remindAt.getTime()) / 60_000;
  return {
    id: r.id,
    kind: isReminderKind(r.kind) ? r.kind : "TASK",
    title: r.title,
    when: toLocalInput(r.dueAt, timeZone),
    whenText: formatDayTime(r.dueAt, now, timeZone),
    late: r.dueAt < now,
    leadMinutes: LEAD_OPTIONS.findLast((o) => o.value <= lead)?.value ?? 0,
    place: r.place,
    notes: r.notes,
    done: r.doneAt !== null,
  };
}

/** Documentos e perguntas de uma candidatura que ainda não saiu, e o painel que envia. */
async function Preparation({ userId, app, now }: { userId: string; app: ApplicationDetail; now: Date }) {
  const { profileId, matchId } = app;
  const path = `/candidaturas/${app.id}`;
  const byEmail = app.channel === "EMAIL";
  const formUrl = app.applyUrl ?? app.jobUrl;
  const site = platformOf(formUrl);
  const [access, matchTasks, formTasks, resumes, letters, draftable, problem, guardianMissing, connections, sender, limits, draft] = await Promise.all([
    aiAccess(userId, profileId),
    matchId ? latestTasksForMatch(userId, matchId) : null,
    latestTasks(userId, profileId, "FORM_ANSWERS", 20),
    prisma.resume.findMany({ where: { profileId }, select: { id: true, title: true, kind: true, language: true, matchId: true }, orderBy: [{ kind: "asc" }, { createdAt: "desc" }] }),
    prisma.coverLetter.findMany({ where: { profileId }, select: { id: true, title: true, language: true, matchId: true }, orderBy: { createdAt: "desc" }, take: 60 }),
    byEmail ? [] : draftableKeys(app.id),
    approvalProblem(userId, app),
    minorWithoutGuardian(profileId),
    listConnections(profileId),
    getEmailSender(profileId),
    sendingStatus(profileId, app, now),
    byEmail ? loadEmailDraft(userId, app) : null,
  ]);
  const connected = connections.length > 0;
  const texts = !byEmail && (site.fill === "copy" || !connected) ? await copyTexts(userId, profileId, app) : [];

  const option = (d: { id: string; title: string; language: string; matchId: string | null }, main = false): DocumentOption => ({
    id: d.id,
    label: `${d.title} · ${LOCALE_LABEL.get(d.language) ?? d.language}${main ? " · principal" : ""}`,
    own: matchId !== null && d.matchId === matchId,
  });
  const resumeTask = pendingTask(matchTasks?.TAILORED_RESUME, null);
  const letterTask = pendingTask(matchTasks?.COVER_LETTER, null);
  const formTask = pendingTask(
    formTasks.find((t) => t.params?.applicationId === app.id),
    app.questionsAt,
  );
  const generating = isActive(resumeTask) || isActive(letterTask);
  const reading = Boolean(app.questionsUntil && app.questionsUntil > now);
  // Um envio sem desfecho vem antes de qualquer outro: é o que a pessoa precisa resolver.
  const latest = app.submissions.find((s) => s.status === "SENDING" || s.status === "UNCERTAIN") ?? app.submissions[0] ?? null;
  const blocks = limits.check.reasons.filter((r) => r.code !== "interval");
  const locale = documentLocale(app.language);

  const data: SendPanelData = {
    applicationId: app.id,
    profileId,
    channel: app.channel,
    site,
    formUrl,
    resumeId: app.resumeId,
    guardianMissing,
    problem,
    latest: latest
      ? {
          id: latest.id,
          status: latest.status,
          method: latest.method,
          waitText: latest.notBefore && latest.notBefore > now ? formatDayTime(latest.notBefore, now, limits.settings.timeZone) : null,
          error: latest.error,
        }
      : null,
    limits: blocks.length
      ? `${blocks.map((r) => r.message).join(" ")}${limits.check.nextAt ? ` O que você aprovar agora sai a partir de ${formatDayTime(limits.check.nextAt, now, limits.settings.timeZone)}.` : ""}`
      : null,
    extensionConnected: connected,
    autoSubmit: limits.settings.formAutoSubmit,
    email: byEmail ? { draft, sender: (sender?.status as "ok" | "pending" | "error" | undefined) ?? null } : null,
    adEmail: findApplicationEmail(app.description)?.email ?? null,
    texts,
    nowInput: toLocalInput(now, limits.settings.timeZone),
  };
  const emailLeaving = latest?.method === "EMAIL" && (latest.status === "SENDING" || (latest.status === "QUEUED" && !data.latest?.waitText));

  return (
    <>
      <TaskRefresher active={reading || generating || isActive(formTask) || emailLeaving} intervalMs={reading ? 1500 : undefined} />
      <Panel title="Documentos" description="O que vai com esta candidatura. O currículo principal nunca muda: cada versão é salva à parte.">
        <div className="flex flex-col gap-5">
          <DocumentsForm
            applicationId={app.id}
            resumes={resumes.map((r) => option(r, r.kind === "MASTER"))}
            letters={letters.map((l) => option(l))}
            resumeId={app.resumeId}
            letterId={app.coverLetterId}
            byEmail={byEmail}
          />
          {matchId ? (
            <Disclosure
              icon={<Sparkles />}
              title="Gerar com IA para esta vaga"
              summary={access.ok ? "Currículo e carta a partir do seu perfil, conferidos frase a frase" : access.message}
              open={Boolean(resumeTask ?? letterTask)}
            >
              {access.ok ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div className="flex flex-col gap-3">
                    <TailoredResumeForm
                      matchId={matchId}
                      resumes={resumes.filter((r) => r.kind !== "TAILORED").map((r) => ({ id: r.id, title: r.title, master: r.kind === "MASTER" }))}
                      defaultLanguage={locale}
                      disabled={isActive(resumeTask)}
                    />
                    {resumeTask ? <TaskStatusLine task={resumeTask} path={path} now={now} /> : null}
                  </div>
                  <div className="flex flex-col gap-3">
                    <CoverLetterForm matchId={matchId} defaultLanguage={locale} disabled={isActive(letterTask)} />
                    {letterTask ? <TaskStatusLine task={letterTask} path={path} now={now} /> : null}
                  </div>
                </div>
              ) : (
                <Link href="/configuracoes/provedores-ia" className={buttonClass("secondary", "sm")}>
                  Configurar a IA
                </Link>
              )}
            </Disclosure>
          ) : null}
        </div>
      </Panel>

      {!byEmail ? (
        <Panel
          title="Respostas"
          description="O que o formulário pergunta e o que vai em cada campo. Contato e documentos saem direto do perfil."
          bodyClassName=""
        >
          <Answers
            applicationId={app.id}
            answers={app.answers}
            canLoad={Boolean(officialForm(app)) && !reading}
            draftable={access.ok && !reading && !isActive(formTask) ? draftable.length : 0}
            emptyText={
              reading
                ? "Elas aparecem aqui em instantes, sem precisar recarregar."
                : app.questionsAt
                ? "O formulário só pede dados de contato e documentos, que o Farol já tem."
                : site.fill === "copy"
                  ? "Este site não publica as perguntas. Se aparecer alguma, use o banco de respostas ou peça um rascunho à IA na página da vaga."
                  : "As perguntas aparecem aqui quando você abrir o formulário com a extensão."
            }
            status={
              reading ? (
                <p className="flex items-center gap-2 text-[13px] text-fg-muted" role="status">
                  <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> Lendo as perguntas do formulário oficial…
                </p>
              ) : formTask ? (
                <TaskStatusLine task={formTask} path={path} now={now} />
              ) : undefined
            }
          />
        </Panel>
      ) : null}

      <SendPanel data={data} />
    </>
  );
}

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, user] = await Promise.all([params, requireUser()]);
  let app: ApplicationDetail;
  try {
    app = await getApplication(user.id, id);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const now = new Date();
  // O navegador parou no meio de um envio: a pergunta aparece já, sem esperar o agendador.
  if (app.submissions.some((s) => s.status === "SENDING" && s.leaseUntil && s.leaseUntil < now)) {
    await expireLeases(now, app.profileId);
    app = await getApplication(user.id, id);
  }
  const [{ settings }, replies, connected] = await Promise.all([sendingStatus(app.profileId, app, now), repliesOf(app.id), hasMailbox(app.profileId)]);
  const waiting = replies.filter((r) => r.status === "PENDING");
  const { timeZone } = settings;
  const conference = { profileId: app.profileId, targets: waiting.length ? await replyTargets(user.id, app.profileId) : [], timeZone, now };
  const nowInput = toLocalInput(now, timeZone);
  const preparing = isPreparing(app.stage);
  const { match } = app;
  const job = match?.opportunity;
  const over = job?.closedAt ?? (job?.expiresAt && job.expiresAt < now ? job.expiresAt : null);
  const via = app.channel === "EMAIL" ? "E-mail" : platformOf(app.applyUrl ?? app.jobUrl).label;

  const details = [
    { label: "Empresa", value: app.company ?? "Não informada" },
    ...(app.locationText ? [{ label: "Local", value: app.locationText }] : []),
    { label: "Fonte", value: sourceName(app.source) },
    { label: "Candidatura por", value: via },
    ...(match?.aiScore != null
      ? [{ label: "Compatibilidade", value: `${match.aiScore}%${match.aiRecommendation ? ` · ${RECOMMENDATION_LABELS[match.aiRecommendation as Recommendation] ?? ""}` : ""}` }]
      : []),
    ...(match?.eligibilityStatus ? [{ label: "Elegibilidade", value: ELIGIBILITY_LABELS[match.eligibilityStatus as keyof typeof ELIGIBILITY_LABELS] }] : []),
    { label: "Criada", value: formatDateTime(app.createdAt, "pt-BR", timeZone) },
    ...(app.sentAt ? [{ label: "Enviada", value: formatDateTime(app.sentAt, "pt-BR", timeZone) }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/candidaturas" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
          <ChevronLeft className="size-4" aria-hidden /> Candidaturas · {app.profile.label}
        </Link>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{app.title}</h1>
            <p className="mt-1.5 text-sm text-fg-muted">
              {app.company ?? "Empresa não informada"}
              {app.locationText ? ` · ${app.locationText}` : ""}
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-1.5">
              <Badge tone={STAGE_TONES[app.stage]}>{STAGE_LABELS[app.stage]}</Badge>
              {app.origin === "AUTO" ? (
                <Badge>
                  <Sparkles className="size-3" aria-hidden /> Modo automático
                </Badge>
              ) : null}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {match ? (
              <Link href={`/oportunidades/${match.id}`} className={buttonClass("ghost")}>
                Análise da vaga
              </Link>
            ) : null}
            <a href={app.jobUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary")}>
              Abrir a vaga <ExternalLink aria-hidden />
            </a>
          </div>
        </div>
      </div>

      <PendingReplies {...conference} replies={waiting} total={waiting.length} single />

      {preparing && over ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="A vaga pode ter encerrado">
          Ela saiu de {sourceName(app.source)} ou passou do prazo em {formatDay(over)}. Confira no site antes de se candidatar.
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          {preparing ? <Preparation userId={user.id} app={app} now={now} /> : null}
          <SentRecord submissions={app.submissions} timeZone={timeZone} ask={!preparing} />
          {preparing && !replies.length ? null : <CompanyReplies {...conference} applicationId={app.id} replies={replies} connected={connected} nowInput={nowInput} />}
          <Timeline events={app.events} timeZone={timeZone} />
        </div>
        <aside className={preparing ? "flex min-w-0 flex-col gap-6" : "flex min-w-0 flex-col gap-6 max-lg:order-first"}>
          <Panel title="Etapa">
            <StagePicker target={{ id: app.id, title: app.title, stage: app.stage }} nowInput={nowInput} />
          </Panel>
          {preparing || isInProgress(app.stage) || app.reminders.length ? (
            <Reminders applicationId={app.id} reminders={app.reminders.map((r) => reminderView(r, now, timeZone))} nowInput={nowInput} />
          ) : null}
          <Notes applicationId={app.id} notes={app.notes ?? ""} max={NOTES_MAX} />
          <Panel title="Detalhes">
            <DefinitionList items={details} />
          </Panel>
          <ApplicationOptions
            applicationId={app.id}
            company={settings.autoEnabled || app.origin === "AUTO" ? app.company : null}
            blocked={Boolean(app.company) && settings.criteria.blockedCompanies.some((c) => companyKey(c) === companyKey(app.company))}
          />
        </aside>
      </div>
    </div>
  );
}
