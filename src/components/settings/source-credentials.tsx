"use client";

import { useActionState } from "react";
import { KeyRound } from "lucide-react";
import { deleteCredentialAction, saveCredentialAction, updateCredentialSettingsAction } from "@/modules/search/actions";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

export interface CredentialView {
  source: "adzuna" | "jooble" | "himalayas" | "tavily";
  label: string;
  /** Sem a chave, a fonte não funciona. */
  required: boolean;
  signupUrl: string;
  signupHint: string;
  /** O que muda sem a chave, quando ela é opcional. */
  withoutKey?: string;
  /** "consultas" ou "buscas", nos textos do limite. */
  unit?: string;
  /** De onde vem o limite máximo. */
  limitHint?: string;
  defaultLimit: number;
  maxLimit: number;
  usedToday: number;
  status: null | {
    hint: string;
    dailyLimit: number;
    host?: string;
    lastStatus: string | null;
    lastError: string | null;
    checkedAt: string | null;
  };
}

function SecretFields({ source, e }: { source: CredentialView["source"]; e: (n: string) => string[] | undefined }) {
  if (source === "adzuna")
    return (
      <>
        <Field label="App ID" htmlFor={`${source}-appId`} error={e("appId")}>
          <Input id={`${source}-appId`} name="appId" autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="App Key" htmlFor={`${source}-appKey`} error={e("appKey")}>
          <Input id={`${source}-appKey`} name="appKey" type="password" autoComplete="new-password" spellCheck={false} />
        </Field>
      </>
    );
  return (
    <Field label="Chave de API" htmlFor={`${source}-apiKey`} error={e("apiKey")} className="@md:col-span-2">
      <Input id={`${source}-apiKey`} name="apiKey" type="password" autoComplete="new-password" spellCheck={false} />
    </Field>
  );
}

export function SourceCredentialCard({ view }: { view: CredentialView }) {
  const [saveState, save] = useActionState(saveCredentialAction, undefined);
  const [limitState, updateLimit] = useActionState(updateCredentialSettingsAction, undefined);
  const [removeState, remove] = useActionState(deleteCredentialAction, undefined);
  const e = (n: string) => errorsFor(saveState, n);
  const configured = view.status !== null;
  const limit = view.status?.dailyLimit ?? view.defaultLimit;
  const unit = view.unit ?? "consultas";

  return (
    <section className="surface p-5 sm:p-6">
      <div className="@container flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-semibold text-fg">
              <KeyRound className="size-4 text-fg-subtle" aria-hidden /> {view.label}
            </h3>
            <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{view.signupHint}</p>
          </div>
          {configured ? (
            view.status!.lastStatus === "error" ? (
              <Badge tone="danger">Com erro</Badge>
            ) : view.status!.lastStatus === "ok" ? (
              <Badge tone="success">Conectada</Badge>
            ) : (
              <Badge tone="warning">Não testada</Badge>
            )
          ) : view.required ? (
            <Badge tone="warning">Sem chave</Badge>
          ) : (
            <Badge>Opcional</Badge>
          )}
        </div>

        {configured ? (
          <p className="text-[13px] text-fg-muted">
            Chave cadastrada <span className="num text-fg">{view.status!.hint || "(oculta)"}</span>
            {view.status!.host ? ` · ${view.status!.host}` : ""} · {view.usedToday} de {limit} {unit} hoje
            {view.status!.lastError ? <span className="mt-1 block text-danger">{view.status!.lastError}</span> : null}
          </p>
        ) : (
          <p className="text-[13px] text-fg-muted">
            <a href={view.signupUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Criar a chave gratuita
            </a>{" "}
            e colar aqui. Ela fica criptografada e nunca volta a ser exibida.
            {view.withoutKey ? ` ${view.withoutKey}` : ""}
          </p>
        )}

        <form action={save} className="grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2" noValidate>
          <input type="hidden" name="source" value={view.source} />
          <SecretFields source={view.source} e={e} />
          {view.source === "jooble" ? (
            <Field label="Domínio da chave" htmlFor="jooble-host" error={e("host")} hint="O país do domínio em que você criou a chave (br.jooble.org = Brasil).">
              <Input id="jooble-host" name="host" defaultValue={view.status?.host ?? "br.jooble.org"} spellCheck={false} />
            </Field>
          ) : null}
          <Field label={`Limite de ${unit} por dia`} htmlFor={`${view.source}-limit`} error={e("dailyLimit")} hint={view.limitHint ?? `Até ${view.maxLimit} (limite do plano gratuito).`}>
            <Input id={`${view.source}-limit`} name="dailyLimit" inputMode="numeric" defaultValue={String(limit)} />
          </Field>
          <div className="flex flex-wrap items-center gap-2 @md:col-span-2">
            <SubmitButton variant={configured ? "secondary" : "accent"} pendingLabel="Testando a chave…">
              {configured ? "Trocar chave e testar" : "Salvar e testar"}
            </SubmitButton>
            <FormMessage state={saveState} className="flex-1" />
          </div>
        </form>

        {configured ? (
          <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <form action={updateLimit} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="source" value={view.source} />
              {view.source === "jooble" ? <input type="hidden" name="host" value={view.status!.host ?? ""} /> : null}
              <Field label="Só o limite diário" htmlFor={`${view.source}-limit-only`}>
                <Input id={`${view.source}-limit-only`} name="dailyLimit" inputMode="numeric" defaultValue={String(limit)} className="w-28" />
              </Field>
              <SubmitButton size="md">Atualizar limite</SubmitButton>
            </form>
            <form action={remove} className="ml-auto">
              <input type="hidden" name="source" value={view.source} />
              <ConfirmSubmit confirmLabel="Remover a chave" size="md">
                Remover chave
              </ConfirmSubmit>
            </form>
            <FormMessage state={limitState?.message ? limitState : removeState} className="w-full" />
          </div>
        ) : null}
      </div>
    </section>
  );
}
