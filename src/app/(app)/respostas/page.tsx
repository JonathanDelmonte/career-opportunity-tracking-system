import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound, MessageSquareText, Plus, Sparkles } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { aiAccess } from "@/modules/ai/consent";
import { latestTasks } from "@/modules/ai/queue";
import type { AnswerReport } from "@/modules/ai/tasks/answers";
import { ANSWERS_PER_PROFILE_MAX } from "@/modules/ai/tasks/answers";
import { aiConsentViews } from "@/modules/ai/views";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { AnswerForm, DeleteAnswerForm } from "@/components/ai/answer-forms";
import { AiConsentForm } from "@/components/ai/consent-form";
import { AnswerDraftForm } from "@/components/ai/request-forms";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { TaskStatusLine, isActive } from "@/components/ai/task-status";

export const metadata: Metadata = { title: "Banco de respostas" };
// Os rascunhos pedidos aqui rodam logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

const LOCALE_LABEL = new Map<string, string>(RESUME_LOCALES.map((l) => [l.value, l.label]));

export default async function AnswersPage() {
  const user = await requireUser();
  const activeId = await resolveActiveProfileId(user.id, user.activeProfileId);
  const profile = activeId ? await prisma.profile.findFirst({ where: { id: activeId, userId: user.id }, select: { id: true, label: true } }) : null;
  if (!profile) {
    return (
      <>
        <PageHeader title="Banco de respostas" />
        <EmptyState title="Nenhum perfil" description="Crie um perfil para guardar respostas de candidatura." action={<Link href="/perfis" className={buttonClass("secondary", "sm")}>Ir para perfis</Link>} />
      </>
    );
  }
  const [entries, access, tasks] = await Promise.all([
    prisma.answerBankEntry.findMany({ where: { profileId: profile.id }, orderBy: { updatedAt: "desc" } }),
    aiAccess(user.id, profile.id),
    latestTasks(user.id, profile.id, "ANSWER_DRAFT", 8),
  ]);
  const consent = !access.ok && access.reason === "no_consent" ? (await aiConsentViews(user.id, profile.id))[0] : null;
  const shown = tasks.filter((t) => isActive(t) || t.status === "FAILED").slice(0, 4);
  const active = tasks.some(isActive);

  return (
    <>
      <TaskRefresher active={active} />
      <PageHeader
        title="Banco de respostas"
        description={`Respostas prontas para perguntas frequentes de candidatura do perfil ${profile.label}. A IA rascunha a partir do perfil; as que você revisar preenchem os formulários sozinhas.`}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel title="Rascunhar com IA" description="Cole a pergunta do formulário. A resposta usa só o que está no perfil e aponta quando falta uma informação sua.">
          {access.ok ? (
            <div className="flex flex-col gap-4">
              <AnswerDraftForm profileId={profile.id} />
              {shown.map((t) => (
                <TaskStatusLine key={t.id} task={t} path="/respostas" />
              ))}
            </div>
          ) : consent ? (
            <AiConsentForm view={consent} />
          ) : access.reason === "no_provider" ? (
            <Notice tone="accent" icon={<KeyRound />}>
              Cadastre a chave de um provedor de IA para rascunhar respostas.{" "}
              <Link href="/configuracoes/provedores-ia" className="text-accent hover:underline">
                Configurar
              </Link>
            </Notice>
          ) : (
            <Notice tone="warning">{access.message}</Notice>
          )}
        </Panel>

        <Disclosure icon={<Plus />} title="Escrever uma resposta" summary={`Sem IA. Até ${ANSWERS_PER_PROFILE_MAX} respostas por perfil.`}>
          <AnswerForm profileId={profile.id} />
        </Disclosure>

        {entries.length === 0 ? (
          <EmptyState icon={<MessageSquareText />} title="Nenhuma resposta guardada" description="Os rascunhos da IA e as respostas que você escrever aparecem aqui." />
        ) : (
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-fg">
              {entries.length} {entries.length === 1 ? "resposta" : "respostas"}
            </h2>
            {entries.map((e) => {
              const report = (e.report ?? null) as AnswerReport | null;
              return (
                <Disclosure
                  key={e.id}
                  icon={e.origin === "AI" ? <Sparkles /> : <MessageSquareText />}
                  title={e.question}
                  summary={
                    <>
                      {e.origin === "AI" ? "Rascunho da IA" : "Escrita por você"} · {LOCALE_LABEL.get(e.language) ?? e.language} · {formatRelative(e.updatedAt)}
                      {e.origin === "AI" ? (e.reviewedAt ? " · revisada por você" : " · falta revisar e salvar") : ""}
                      {report?.needsUserInput && !e.reviewedAt ? " · precisa de informação sua" : ""}
                    </>
                  }
                >
                  <div className="flex flex-col gap-4">
                    {report?.needsUserInput && report.missingInfo.length ? (
                      <Notice tone="warning" title="Complete com informação sua">
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          {report.missingInfo.map((m, i) => (
                            <li key={i}>{m}</li>
                          ))}
                        </ul>
                      </Notice>
                    ) : null}
                    {report?.removed.length ? (
                      <p className="text-xs text-fg-subtle">
                        <Badge>Verificador</Badge> {report.removed.length} {report.removed.length === 1 ? "frase removida" : "frases removidas"} por não ter base no perfil.
                      </p>
                    ) : null}
                    <AnswerForm profileId={profile.id} entry={{ id: e.id, question: e.question, answer: e.answer, language: e.language }} />
                    <div className="border-t border-line pt-3">
                      <DeleteAnswerForm id={e.id} />
                    </div>
                  </div>
                </Disclosure>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
