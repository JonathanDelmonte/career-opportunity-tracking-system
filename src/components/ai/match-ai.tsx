import Link from "next/link";
import { FileText, KeyRound, Mail, MessageSquareText, ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { latestAnalysis } from "@/modules/ai/analysis/service";
import { aiAccess } from "@/modules/ai/consent";
import { latestTasksForMatch, type TaskView } from "@/modules/ai/queue";
import { aiConsentViews } from "@/modules/ai/views";
import { buttonClass } from "@/components/ui/button";
import { Notice, Panel } from "@/components/ui/layout";
import { AnalysisResult } from "./analysis-view";
import { AiConsentForm } from "./consent-form";
import { AnalyzeForm, AnswerDraftForm, CoverLetterForm, TailoredResumeForm } from "./request-forms";
import { TaskRefresher } from "./task-refresher";
import { TaskStatusLine, isActive } from "./task-status";

/** Idioma padrão dos documentos: o do anúncio, quando o Farol gera documentos nele. */
export function documentLanguage(adLanguage: string | null): string {
  if (!adLanguage) return "pt-BR";
  if (adLanguage === "pt") return "pt-BR";
  return RESUME_LOCALES.some((l) => l.value === adLanguage) ? adLanguage : "pt-BR";
}

const LOCALE_LABEL = new Map<string, string>(RESUME_LOCALES.map((l) => [l.value, l.label]));

/** Mostra a tarefa só se ela for mais nova que o resultado já exibido (ou se ainda estiver rodando). */
function pending(task: TaskView | undefined, resultAt: Date | null): TaskView | null {
  if (!task || task.status === "DONE") return null;
  if (isActive(task)) return task;
  return !resultAt || task.createdAt > resultAt ? task : null;
}

export async function MatchAi({ userId, matchId, profileId, adLanguage }: { userId: string; matchId: string; profileId: string; adLanguage: string | null }) {
  const path = `/oportunidades/${matchId}`;
  const [access, tasks, analysis, resumes, tailored, letters] = await Promise.all([
    aiAccess(userId, profileId),
    latestTasksForMatch(userId, matchId),
    latestAnalysis(userId, matchId),
    prisma.resume.findMany({ where: { profileId, kind: { not: "TAILORED" } }, select: { id: true, title: true, kind: true }, orderBy: { createdAt: "asc" } }),
    prisma.resume.findMany({ where: { profileId, matchId }, select: { id: true, title: true, language: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.coverLetter.findMany({ where: { profileId, matchId }, select: { id: true, title: true, language: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 }),
  ]);
  const consent = !access.ok && access.reason === "no_consent" ? (await aiConsentViews(userId, profileId))[0] : null;
  const answerTask = tasks.ANSWER_DRAFT;
  const answerId = answerTask?.status === "DONE" ? (answerTask.result as { entryId?: string } | null)?.entryId : undefined;
  const answer = answerId ? await prisma.answerBankEntry.findFirst({ where: { id: answerId, profileId }, select: { id: true, question: true, answer: true } }) : null;

  const analysisTask = pending(tasks.MATCH_ANALYSIS, analysis?.createdAt ?? null);
  const resumeTask = pending(tasks.TAILORED_RESUME, tailored[0]?.createdAt ?? null);
  const letterTask = pending(tasks.COVER_LETTER, letters[0]?.createdAt ?? null);
  const answerPending = pending(answerTask, null);
  const active = [tasks.MATCH_ANALYSIS, tasks.TAILORED_RESUME, tasks.COVER_LETTER, tasks.ANSWER_DRAFT].some(isActive);
  const language = documentLanguage(adLanguage);
  const blocked = !access.ok;

  return (
    <>
      <TaskRefresher active={active} />
      <Panel
        id="analise"
        title="Análise com IA"
        description="Requisitos do anúncio comparados com o perfil, com critérios ponderados e as evidências de cada ponto."
        actions={access.ok ? <AnalyzeForm matchId={matchId} again={Boolean(analysis)} disabled={isActive(tasks.MATCH_ANALYSIS)} /> : undefined}
      >
        <div className="flex flex-col gap-4">
          {!access.ok && access.reason === "no_provider" ? (
            <Notice tone="accent" icon={<KeyRound />} title="Nenhum provedor de IA cadastrado">
              <p>Dá para começar de graça com uma chave do Groq. A análise usa só os dados profissionais do perfil.</p>
              <Link href="/configuracoes/provedores-ia" className={buttonClass("secondary", "sm", "mt-2")}>
                Configurar provedores de IA
              </Link>
            </Notice>
          ) : null}
          {!access.ok && access.reason === "minor_without_guardian" ? (
            <Notice tone="warning" icon={<ShieldAlert />} title="Falta a autorização do responsável">
              {access.message}
            </Notice>
          ) : null}
          {consent ? (
            <div className="flex flex-col gap-3">
              <p className="text-[13px] leading-relaxed text-fg-muted">
                Antes do primeiro uso, autorize o envio dos dados profissionais deste perfil aos provedores de IA que você cadastrou.
              </p>
              <AiConsentForm view={consent} />
            </div>
          ) : null}
          {analysisTask ? <TaskStatusLine task={analysisTask} path={path} /> : null}
          {analysis ? (
            <AnalysisResult analysis={analysis} />
          ) : access.ok && !analysisTask ? (
            <p className="text-[13px] text-fg-subtle">Ainda não analisada. A análise leva alguns segundos e aparece aqui.</p>
          ) : null}
        </div>
      </Panel>

      <Panel
        id="documentos-ia"
        title="Currículo, carta e respostas para esta vaga"
        description="Gerados a partir do perfil e conferidos frase a frase: o que não tiver base no perfil é removido. O currículo principal nunca muda; cada versão é salva à parte."
      >
        <div className="flex flex-col gap-6">
          {blocked ? <p className="text-[13px] text-fg-subtle">Disponível depois de configurar a IA e autorizar o uso neste perfil (acima).</p> : null}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="flex flex-col gap-3">
              <h3 className="flex items-center gap-2 text-[13px] font-semibold text-fg">
                <FileText className="size-4 text-fg-subtle" aria-hidden /> Currículo personalizado
              </h3>
              <TailoredResumeForm
                matchId={matchId}
                resumes={resumes.map((r) => ({ id: r.id, title: r.title, master: r.kind === "MASTER" }))}
                defaultLanguage={language}
                disabled={blocked || isActive(tasks.TAILORED_RESUME)}
              />
              {resumeTask ? <TaskStatusLine task={resumeTask} path={path} /> : null}
              {tailored.length ? (
                <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                  {tailored.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-fg">{r.title}</span>
                        <span className="block text-xs text-fg-subtle">
                          {LOCALE_LABEL.get(r.language) ?? r.language} · {formatDateTime(r.createdAt)}
                        </span>
                      </span>
                      <Link href={`/curriculos/${r.id}/comparar`} className={buttonClass("ghost", "sm")}>
                        Comparar
                      </Link>
                      <Link href={`/curriculos/${r.id}`} className={buttonClass("secondary", "sm")}>
                        Abrir
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
            <section className="flex flex-col gap-3">
              <h3 className="flex items-center gap-2 text-[13px] font-semibold text-fg">
                <Mail className="size-4 text-fg-subtle" aria-hidden /> Carta de apresentação
              </h3>
              <CoverLetterForm matchId={matchId} defaultLanguage={language} disabled={blocked || isActive(tasks.COVER_LETTER)} />
              {letterTask ? <TaskStatusLine task={letterTask} path={path} /> : null}
              {letters.length ? (
                <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                  {letters.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[13px]">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-fg">{l.title}</span>
                        <span className="block text-xs text-fg-subtle">
                          {LOCALE_LABEL.get(l.language) ?? l.language} · {formatDateTime(l.createdAt)}
                        </span>
                      </span>
                      <Link href={`/cartas/${l.id}`} className={buttonClass("secondary", "sm")}>
                        Abrir
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </div>
          <section className="flex flex-col gap-3 border-t border-line pt-5">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-fg">
              <MessageSquareText className="size-4 text-fg-subtle" aria-hidden /> Pergunta do formulário de candidatura
            </h3>
            <AnswerDraftForm profileId={profileId} matchId={matchId} defaultLanguage={language} disabled={blocked || isActive(tasks.ANSWER_DRAFT)} />
            {answerPending ? <TaskStatusLine task={answerPending} path={path} /> : null}
            {answer ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-line px-4 py-3">
                <p className="text-xs text-fg-subtle">Último rascunho: {answer.question}</p>
                <p className="whitespace-pre-line text-[13px] leading-relaxed text-fg">{answer.answer}</p>
                <Link href="/respostas" className="text-xs text-accent hover:underline">
                  Revisar e editar no banco de respostas
                </Link>
              </div>
            ) : null}
          </section>
        </div>
      </Panel>
    </>
  );
}
