"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Check, CheckCheck, FileSearch, PencilLine, Sparkles } from "lucide-react";
import { answerQuestionAction, confirmAnswersAction, draftAnswersAction, loadQuestionsAction } from "@/modules/applications/actions";
import { ANSWER_ORIGIN_LABELS } from "@/modules/applications/form/types";
import { LONG_TEXT_MAX, SHORT_TEXT_MAX } from "@/modules/applications/form/values";
import type { AnswerView } from "@/modules/applications/service";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, MultiChoice } from "@/components/ui/choice";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

const YES_NO = ["Sim", "Não"].map((value) => ({ value, label: value }));

/** O controle certo para cada tipo de campo do formulário. */
function AnswerInput({ id, answer }: { id: string; answer: AnswerView }) {
  const { fieldType: type, options, values, question } = answer;
  const first = values[0] ?? "";
  if (options.length) {
    const choices = options.map((o) => ({ value: o, label: o }));
    if (type === "MULTI_SELECT" || type === "CHECKBOX") return <MultiChoice name="value" label={question} options={choices} defaultValue={values} />;
    if (options.length <= 6 && options.every((o) => o.length <= 48)) return <ChoiceGroup name="value" label={question} options={choices} defaultValue={first} clearable />;
    return (
      <Select id={id} name="value" aria-label={question} defaultValue={first}>
        <option value="">Escolha…</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    );
  }
  if (type === "YES_NO") return <ChoiceGroup name="value" label={question} options={YES_NO} defaultValue={first} clearable />;
  if (type === "LONG_TEXT") return <Textarea id={id} name="value" aria-label={question} rows={Math.min(10, Math.max(4, Math.ceil(first.length / 80)))} maxLength={LONG_TEXT_MAX} defaultValue={values.join("\n")} />;
  if (type === "DATE") return <Input id={id} name="value" aria-label={question} type="date" defaultValue={first} className="sm:max-w-52" />;
  if (type === "NUMBER") return <Input id={id} name="value" aria-label={question} inputMode="decimal" maxLength={18} defaultValue={first} className="sm:max-w-52" />;
  return <Input id={id} name="value" aria-label={question} maxLength={SHORT_TEXT_MAX} defaultValue={first} />;
}

function Hidden({ applicationId, answerKey }: { applicationId: string; answerKey: string }) {
  return (
    <>
      <input type="hidden" name="_applicationId" value={applicationId} />
      <input type="hidden" name="_key" value={answerKey} />
    </>
  );
}

function Answer({ applicationId, answer }: { applicationId: string; answer: AnswerView }) {
  const [state, action] = useActionState(answerQuestionAction, undefined);
  const { status, required, values, question, note, origin } = answer;
  const missing = status === "PERSON";
  // Guarda em qual resposta do servidor a edição foi aberta: salvar fecha, errar mantém aberta.
  const [openedAt, setOpenedAt] = useState<number | null | undefined>(missing && required ? null : undefined);
  const open = openedAt !== undefined && (openedAt === (state?.nonce ?? null) || state?.ok === false);
  const id = `resposta-${answer.key}`;
  const source = origin === "PERSON" ? "Resposta sua" : origin === "AI" ? (note?.startsWith("Rascunho da IA") ? null : "Veio de um rascunho da IA") : origin ? `Veio ${ANSWER_ORIGIN_LABELS[origin]}` : null;

  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="whitespace-pre-line break-words text-[13px] leading-snug text-fg-muted">
            {question}
            {required ? (
              <span className="text-accent" title="Obrigatória">
                {" "}
                *
              </span>
            ) : null}
          </p>
          {!open && values.length ? <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-fg">{values.join("\n")}</p> : null}
          {!open && source ? <p className="mt-1 text-xs text-fg-subtle">{source}</p> : null}
          {note && note !== "Falta a sua resposta." ? <p className={cn("mt-1 text-[13px] leading-snug", status === "REVIEW" ? "text-warning" : "text-fg-subtle")}>{note}</p> : null}
        </div>
        {!open ? (
          <div className={cn("flex shrink-0 items-center gap-1", status !== "REVIEW" && "max-sm:-ml-3")}>
            {status === "REVIEW" ? (
              <form action={action}>
                <Hidden applicationId={applicationId} answerKey={answer.key} />
                {values.map((v) => (
                  <input key={v} type="hidden" name="value" value={v} />
                ))}
                <SubmitButton size="sm" variant="secondary" pendingLabel="Salvando…">
                  <Check aria-hidden /> Está certo
                </SubmitButton>
              </form>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setOpenedAt(state?.nonce ?? null)}>
              <PencilLine aria-hidden /> {missing ? "Responder" : "Editar"}
            </Button>
          </div>
        ) : null}
      </div>
      {open ? (
        <form action={action} className="flex flex-col gap-3" noValidate>
          <Hidden applicationId={applicationId} answerKey={answer.key} />
          <AnswerInput id={id} answer={answer} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SubmitButton size="sm" variant="secondary" pendingLabel="Salvando…">
              Salvar resposta
            </SubmitButton>
            {missing && required ? null : (
              <Button size="sm" variant="ghost" onClick={() => setOpenedAt(undefined)}>
                Cancelar
              </Button>
            )}
            <Checkbox name="remember" defaultChecked label={<span className="text-[13px] text-fg-muted">Guardar no banco de respostas</span>} className="items-center" />
          </div>
        </form>
      ) : null}
      {state && !state.ok ? <FormMessage state={state} /> : null}
    </li>
  );
}

function Group({ title, count, action, open = true, children }: { title: string; count: number; action?: ReactNode; open?: boolean; children: ReactNode }) {
  if (!count) return null;
  return (
    <details open={open || undefined} className="group/answers border-t border-line first:border-t-0">
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-5 py-2.5 text-[13px] font-medium text-fg hover:bg-white/[0.02]">
        <span aria-hidden className="text-fg-subtle transition-transform group-open/answers:rotate-90">
          ›
        </span>
        {title} <span className="num font-normal text-fg-subtle">{count}</span>
        {action ? <span className="ml-auto">{action}</span> : null}
      </summary>
      <ul className="divide-y divide-line px-5 pb-5">{children}</ul>
    </details>
  );
}

function ToolbarForm({ action, applicationId, icon, pendingLabel, variant = "secondary", children }: { action: typeof draftAnswersAction; applicationId: string; icon: ReactNode; pendingLabel: string; variant?: "secondary" | "ghost"; children: ReactNode }) {
  const [state, run] = useActionState(action, undefined);
  return (
    <form action={run} className="contents">
      <input type="hidden" name="_applicationId" value={applicationId} />
      <SubmitButton size="sm" variant={variant} pendingLabel={pendingLabel}>
        {icon} {children}
      </SubmitButton>
      <FormMessage state={state} className="order-last w-full" />
    </form>
  );
}

/** Perguntas do formulário e as respostas que vão para ele, separadas pelo que falta fazer. */
export function Answers({
  applicationId,
  answers,
  canLoad,
  draftable,
  emptyText,
  status,
}: {
  applicationId: string;
  answers: AnswerView[];
  /** O sistema da vaga publica as perguntas: dá para ler antes de abrir o formulário. */
  canLoad: boolean;
  /** Perguntas em que um rascunho da IA ajuda. */
  draftable: number;
  emptyText: string;
  /** Situação do pedido à IA, vinda do servidor. */
  status?: ReactNode;
}) {
  const missing = answers.filter((a) => a.status === "PERSON" && a.required);
  const review = answers.filter((a) => a.status === "REVIEW");
  const optional = answers.filter((a) => a.status === "PERSON" && !a.required);
  const ready = answers.filter((a) => a.status === "READY");
  const page = answers.filter((a) => a.status === "PAGE" || a.status === "SENSITIVE");
  const rows = (list: AnswerView[]) => list.map((a) => <Answer key={a.key} applicationId={applicationId} answer={a} />);

  return (
    <>
      {canLoad || draftable || review.length || status ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
          {review.length ? (
            <ToolbarForm action={confirmAnswersAction} applicationId={applicationId} icon={<CheckCheck aria-hidden />} pendingLabel="Salvando…">
              Conferi todas
            </ToolbarForm>
          ) : null}
          {draftable ? (
            <ToolbarForm action={draftAnswersAction} applicationId={applicationId} icon={<Sparkles aria-hidden />} pendingLabel="Pedindo…">
              Rascunhar {draftable === 1 ? "1 resposta" : `${draftable} respostas`} com a IA
            </ToolbarForm>
          ) : null}
          {canLoad ? (
            <ToolbarForm action={loadQuestionsAction} applicationId={applicationId} icon={<FileSearch aria-hidden />} pendingLabel="Lendo…" variant={answers.length ? "ghost" : "secondary"}>
              {answers.length ? "Ler de novo" : "Ler as perguntas do formulário"}
            </ToolbarForm>
          ) : null}
          {status ? <div className="w-full">{status}</div> : null}
        </div>
      ) : null}
      {answers.length ? (
        <div>
          <Group title="Faltam as suas respostas" count={missing.length}>
            {rows(missing)}
          </Group>
          <Group title="Para conferir" count={review.length}>
            {rows(review)}
          </Group>
          <Group title="Prontas" count={ready.length} open={!missing.length && !review.length}>
            {rows(ready)}
          </Group>
          <Group title="Opcionais em branco" count={optional.length} open={false}>
            {rows(optional)}
          </Group>
          <Group title="Só na página do formulário" count={page.length} open={false}>
            {page.map((a) => (
              <li key={a.key} className="py-3 first:pt-0 last:pb-0">
                <p className="break-words text-[13px] leading-snug text-fg-muted">{a.question}</p>
                {a.note ? <p className="mt-0.5 text-xs text-fg-subtle">{a.note}</p> : null}
              </li>
            ))}
          </Group>
        </div>
      ) : (
        <p className="px-5 py-4 text-[13px] leading-relaxed text-fg-subtle">{emptyText}</p>
      )}
    </>
  );
}
