"use client";

import { useActionState } from "react";
import { FileText, Mail, MessageSquareText, RotateCcw, Sparkles, X } from "lucide-react";
import { RESUME_LOCALES } from "@/lib/languages";
import {
  cancelAiTaskAction,
  requestAnalysisAction,
  requestAnswerDraftAction,
  requestCoverLetterAction,
  requestTailoredResumeAction,
  retryAiTaskAction,
} from "@/modules/ai/actions";
import { Field, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

function LanguageSelect({ id, defaultValue }: { id: string; defaultValue: string }) {
  return (
    <Select id={id} name="language" defaultValue={defaultValue}>
      {RESUME_LOCALES.map((l) => (
        <option key={l.value} value={l.value}>
          {l.label}
        </option>
      ))}
    </Select>
  );
}

export function AnalyzeForm({ matchId, again, disabled }: { matchId: string; again: boolean; disabled?: boolean }) {
  const [state, action] = useActionState(requestAnalysisAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="matchId" value={matchId} />
      <SubmitButton variant={again ? "secondary" : "accent"} size="sm" pendingLabel="Pedindo…" disabled={disabled}>
        <Sparkles aria-hidden /> {again ? "Analisar de novo" : "Analisar com IA"}
      </SubmitButton>
      <FormMessage state={state} className="w-full" />
    </form>
  );
}

export interface BaseResumeOption {
  id: string;
  title: string;
  master: boolean;
}

export function TailoredResumeForm({ matchId, resumes, defaultLanguage, disabled }: { matchId: string; resumes: BaseResumeOption[]; defaultLanguage: string; disabled?: boolean }) {
  const [state, action] = useActionState(requestTailoredResumeAction, undefined);
  const master = resumes.find((r) => r.master);
  return (
    <form action={action} className="@container flex flex-col gap-3" noValidate>
      <input type="hidden" name="matchId" value={matchId} />
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
        <Field label="Idioma" htmlFor={`tailored-lang-${matchId}`}>
          <LanguageSelect id={`tailored-lang-${matchId}`} defaultValue={defaultLanguage} />
        </Field>
        <Field label="Currículo de base" htmlFor={`tailored-base-${matchId}`} error={errorsFor(state, "baseResumeId")}>
          <Select id={`tailored-base-${matchId}`} name="baseResumeId" defaultValue={master?.id ?? resumes[0]?.id ?? ""}>
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
                {r.master ? " (principal)" : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" pendingLabel="Pedindo…" disabled={disabled || resumes.length === 0}>
          <FileText aria-hidden /> Gerar currículo para a vaga
        </SubmitButton>
        <FormMessage state={state} className="w-full" />
      </div>
    </form>
  );
}

export function CoverLetterForm({ matchId, defaultLanguage, disabled }: { matchId: string; defaultLanguage: string; disabled?: boolean }) {
  const [state, action] = useActionState(requestCoverLetterAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="matchId" value={matchId} />
      <Field label="Idioma" htmlFor={`letter-lang-${matchId}`}>
        <LanguageSelect id={`letter-lang-${matchId}`} defaultValue={defaultLanguage} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" pendingLabel="Pedindo…" disabled={disabled}>
          <Mail aria-hidden /> Gerar carta de apresentação
        </SubmitButton>
        <FormMessage state={state} className="w-full" />
      </div>
    </form>
  );
}

export function AnswerDraftForm({ profileId, matchId, defaultLanguage = "pt-BR", disabled }: { profileId: string; matchId?: string; defaultLanguage?: string; disabled?: boolean }) {
  const [state, action] = useActionState(requestAnswerDraftAction, undefined);
  const id = matchId ?? profileId;
  const question = state && !state.ok && typeof state.values?.question === "string" ? state.values.question : "";
  return (
    <form action={action} className="@container flex flex-col gap-3" noValidate>
      <input type="hidden" name="profileId" value={profileId} />
      {matchId ? <input type="hidden" name="matchId" value={matchId} /> : null}
      <Field
        label="Pergunta do formulário"
        htmlFor={`answer-q-${id}`}
        error={errorsFor(state, "question")}
        hint="Ex.: “Por que você quer trabalhar aqui?” ou “Conte um projeto de que se orgulha”. Perguntas sobre raça, gênero, saúde, religião e outros dados sensíveis não são enviadas à IA."
      >
        <Textarea id={`answer-q-${id}`} name="question" rows={3} maxLength={1000} defaultValue={question} key={state?.nonce} />
      </Field>
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-[minmax(0,14rem)_1fr] @md:items-end">
        <Field label="Idioma da resposta" htmlFor={`answer-lang-${id}`}>
          <LanguageSelect id={`answer-lang-${id}`} defaultValue={defaultLanguage} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton size="sm" pendingLabel="Pedindo…" disabled={disabled}>
            <MessageSquareText aria-hidden /> Rascunhar resposta
          </SubmitButton>
        </div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Cancelar (na fila) ou tentar de novo (falhou ou esperando o provedor). */
export function TaskControls({ taskId, status, path }: { taskId: string; status: string; path: string }) {
  const [cancelState, cancel] = useActionState(cancelAiTaskAction, undefined);
  const [retryState, retry] = useActionState(retryAiTaskAction, undefined);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "QUEUED" || status === "FAILED" ? (
        <form action={retry}>
          <input type="hidden" name="taskId" value={taskId} />
          <input type="hidden" name="path" value={path} />
          <SubmitButton size="sm" variant="ghost" pendingLabel="Tentando…">
            <RotateCcw aria-hidden /> Tentar agora
          </SubmitButton>
        </form>
      ) : null}
      {status === "QUEUED" ? (
        <form action={cancel}>
          <input type="hidden" name="taskId" value={taskId} />
          <input type="hidden" name="path" value={path} />
          <SubmitButton size="sm" variant="ghost" pendingLabel="Cancelando…">
            <X aria-hidden /> Cancelar
          </SubmitButton>
        </form>
      ) : null}
      <FormMessage state={retryState?.message ? retryState : cancelState} className="w-full" />
    </div>
  );
}
