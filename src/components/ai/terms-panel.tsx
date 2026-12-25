import Link from "@/components/ui/link";
import { languageName } from "@/lib/languages";
import { aiAccess } from "@/modules/ai/consent";
import { normalizeText } from "@/modules/ai/lexicon";
import { latestTasks } from "@/modules/ai/queue";
import type { TermsResult } from "@/modules/ai/tasks/terms";
import { EXCLUDED_MAX, KEYWORDS_MAX } from "@/modules/operations/options";
import { Panel } from "@/components/ui/layout";
import { ApplyTermsForm, SuggestTermsForm } from "./terms-forms";
import { TaskRefresher } from "./task-refresher";
import { TaskStatusLine, isActive } from "./task-status";

/** Sugestões da IA de nomes alternativos do cargo (outras línguas e países) para uma operação. */
export async function TermsPanel({
  userId,
  operation,
}: {
  userId: string;
  operation: { id: string; profileId: string; keywords: string[]; excludedKeywords: string[] };
}) {
  const [access, tasks] = await Promise.all([aiAccess(userId, operation.profileId), latestTasks(userId, operation.profileId, "SEARCH_TERMS", 20)]);
  const task = tasks.find((t) => (t.params as { operationId?: string } | null)?.operationId === operation.id) ?? null;
  const result = task?.status === "DONE" ? (task.result as TermsResult | null) : null;
  const have = new Set(operation.keywords.map(normalizeText));
  const excluded = new Set(operation.excludedKeywords.map(normalizeText));
  const path = `/operacoes/${operation.id}/editar`;

  return (
    <Panel
      title="Termos alternativos com IA"
      description="A IA lê o objetivo e os critérios da operação e sugere outros nomes do cargo, nas línguas e nos países dela, e palavras para excluir. Você escolhe o que entra."
      actions={access.ok ? <SuggestTermsForm operationId={operation.id} again={Boolean(result)} disabled={isActive(task)} /> : undefined}
      className="mb-6"
    >
      <TaskRefresher active={isActive(task)} />
      {!access.ok ? (
        <p className="text-[13px] text-fg-muted">
          {access.message}{" "}
          {access.reason === "no_provider" ? (
            <Link href="/configuracoes/provedores-ia" className="text-accent hover:underline">
              Configurar
            </Link>
          ) : access.reason === "no_consent" ? (
            <Link href="/configuracoes/privacidade#ia" className="text-accent hover:underline">
              Autorizar
            </Link>
          ) : null}
        </p>
      ) : task && task.status !== "DONE" ? (
        <TaskStatusLine task={task} path={path} />
      ) : result ? (
        <ApplyTermsForm
          taskId={task!.id}
          full={{ keywords: operation.keywords.length >= KEYWORDS_MAX, excluded: operation.excludedKeywords.length >= EXCLUDED_MAX }}
          terms={result.terms.map((t) => ({
            term: t.term,
            detail: `${languageName(t.language)} · ${t.why}`,
            present: have.has(normalizeText(t.term)),
          }))}
          exclude={result.exclude.map((t) => ({ term: t.term, detail: t.why, present: excluded.has(normalizeText(t.term)) }))}
        />
      ) : (
        <p className="text-[13px] text-fg-subtle">
          Útil para buscar a mesma vaga com os nomes usados em outros países (ex.: Desenvolvedor Front-end, Frontend Developer, Sviluppatore Frontend). Limite: {KEYWORDS_MAX}{" "}
          termos e {EXCLUDED_MAX} exclusões por operação.
        </p>
      )}
    </Panel>
  );
}
