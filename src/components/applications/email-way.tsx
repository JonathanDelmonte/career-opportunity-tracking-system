"use client";

import { useActionState, useState } from "react";
import Link from "@/components/ui/link";
import { CheckCheck, ExternalLink, Mail, Paperclip, RotateCcw } from "lucide-react";
import { approveApplicationsAction, resetEmailDraftAction, saveEmailDraftAction } from "@/modules/applications/actions";
import { cleanDraft, gmailComposeUrl } from "@/modules/applications/email/compose";
import type { EmailDraft } from "@/modules/applications/service";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";
import { DefinitionList, Notice } from "@/components/ui/layout";
import { AlreadySent } from "./already-sent";

type Text = Pick<EmailDraft, "to" | "subject" | "body">;

const same = (a: Text, b: Text) => a.to === b.to && a.subject === b.subject && a.body === b.body;

/** Salva o que está na tela e, no botão de aprovar, aprova em seguida: o que sai é o que a pessoa está vendo. */
async function submitEmail(_prev: Awaited<ReturnType<typeof saveEmailDraftAction>>, fd: FormData) {
  const saved = fd.has("changed") ? await saveEmailDraftAction(undefined, fd) : undefined;
  if (fd.get("intent") !== "approve" || (saved && !saved.ok)) return saved;
  return approveApplicationsAction(undefined, fd);
}

/** Candidatura por e-mail: a pessoa revisa o texto e aprova, ou envia pela própria caixa. */
export function EmailWay({
  applicationId,
  profileId,
  draft,
  sender,
  offerGmail,
  queued,
  problem,
  resumeId,
  nowInput,
}: {
  applicationId: string;
  profileId: string;
  draft: EmailDraft;
  sender: "ok" | "pending" | "error" | null;
  /** Sugere conectar o Gmail (não faz sentido para menor sem a autorização do responsável). */
  offerGmail: boolean;
  queued: boolean;
  problem: string | null;
  resumeId: string | null;
  nowInput: string;
}) {
  const [state, submit] = useActionState(submitEmail, undefined);
  // Nulo enquanto ninguém mexe: o texto acompanha o servidor (trocar a carta refaz a mensagem).
  const [typed, setTyped] = useState<Text | null>(null);
  const [seen, setSeen] = useState<Text>(draft);
  const [resetState, reset] = useActionState(async (_prev: Awaited<ReturnType<typeof resetEmailDraftAction>>, fd: FormData) => {
    const result = await resetEmailDraftAction(undefined, fd);
    if (result?.ok) setTyped(null);
    return result;
  }, undefined);
  if (!same(seen, draft)) {
    setSeen(draft);
    if (typed && same(cleanDraft(typed), draft)) setTyped(null);
  }
  const values = typed ?? draft;
  const changed = typed !== null && !same(cleanDraft(typed), draft);
  const edit = (field: keyof Text) => (e: { target: { value: string } }) => setTyped({ to: values.to, subject: values.subject, body: values.body, [field]: e.target.value });

  if (queued)
    return (
      <>
        <DefinitionList
          items={[
            { label: "Para", value: draft.to },
            { label: "Assunto", value: draft.subject },
            { label: "Mensagem", value: <span className="whitespace-pre-line break-words">{draft.body}</span> },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <AlreadySent applicationId={applicationId} nowInput={nowInput} />
        </div>
      </>
    );

  return (
    <>
      <form
        action={submit}
        className="flex flex-col gap-3"
        noValidate
        // Enter num campo de uma linha não pode aprovar o envio.
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
        }}
      >
        <input type="hidden" name="_applicationId" value={applicationId} />
        <input type="hidden" name="_profileId" value={profileId} />
        <input type="hidden" name="id" value={applicationId} />
        {changed ? <input type="hidden" name="changed" value="1" /> : null}
        <Field label="Para" htmlFor="email-to" error={errorsFor(state, "to")}>
          <Input id="email-to" name="to" type="email" inputMode="email" autoComplete="off" maxLength={200} value={values.to} onChange={edit("to")} />
        </Field>
        <Field label="Assunto" htmlFor="email-subject" error={errorsFor(state, "subject")}>
          <Input id="email-subject" name="subject" maxLength={200} value={values.subject} onChange={edit("subject")} />
        </Field>
        <Field label="Mensagem" htmlFor="email-body" error={errorsFor(state, "body")}>
          <Textarea id="email-body" name="body" rows={12} maxLength={8000} value={values.body} onChange={edit("body")} />
        </Field>
        <p className="flex items-center gap-2 text-[13px] text-fg-muted">
          <Paperclip className="size-4 shrink-0 text-fg-subtle" aria-hidden /> O currículo escolhido vai em anexo, em PDF.
        </p>
        <FormMessage state={state} />
        {sender === "ok" || changed ? (
          <div className="flex flex-wrap items-center gap-2">
            {sender === "ok" ? (
              <SubmitButton variant="accent" name="intent" value="approve" pendingLabel="Aprovando…" disabled={Boolean(problem)}>
                <CheckCheck aria-hidden /> Aprovar e enviar
              </SubmitButton>
            ) : null}
            {changed ? (
              <SubmitButton variant="secondary" name="intent" value="save" pendingLabel="Salvando…">
                Salvar e-mail
              </SubmitButton>
            ) : null}
          </div>
        ) : null}
      </form>
      {sender !== "ok" && offerGmail ? (
        <Notice tone="neutral" icon={<Mail />} title={sender === "error" ? "A conexão com o seu Gmail falhou" : "O Farol pode enviar pelo seu Gmail"}>
          <p>Ele usa um script que você instala na sua própria conta e que só tem permissão para enviar. Sem isso, abra o e-mail pronto no Gmail e anexe o currículo.</p>
          <Link href="/configuracoes/integracoes/gmail" className={buttonClass("secondary", "sm", "mt-2")}>
            {sender === "error" ? "Conferir a conexão" : "Conectar o Gmail"}
          </Link>
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <a href={gmailComposeUrl(values)} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass(sender === "ok" ? "secondary" : "accent")}>
          Abrir no meu Gmail <ExternalLink aria-hidden />
        </a>
        {sender !== "ok" && resumeId ? (
          <DownloadLink href={`/api/v1/resumes/${resumeId}/export?format=pdf`} className={buttonClass("secondary")}>
            Baixar o currículo
          </DownloadLink>
        ) : null}
        <AlreadySent applicationId={applicationId} nowInput={nowInput} />
        {draft.edited ? (
          <form action={reset} className="contents">
            <input type="hidden" name="_applicationId" value={applicationId} />
            <SubmitButton variant="ghost" pendingLabel="Refazendo…">
              <RotateCcw aria-hidden /> Refazer a partir da carta
            </SubmitButton>
            {resetState && !resetState.ok ? <FormMessage state={resetState} className="w-full" /> : null}
          </form>
        ) : null}
      </div>
    </>
  );
}
