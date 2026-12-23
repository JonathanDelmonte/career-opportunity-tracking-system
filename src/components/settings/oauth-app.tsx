"use client";

import { useActionState, type ReactNode } from "react";
import { CircleCheck, Info, KeyRound, TriangleAlert } from "lucide-react";
import { removeOAuthAppAction, saveOAuthAppAction } from "@/modules/oauth/actions";
import type { OAuthAppView } from "@/modules/oauth/apps";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { CopyButton } from "@/components/ui/copy-button";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickValue, SubmitButton } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";

/** Cadastro do aplicativo de login no Google ou na Microsoft, usado pelas agendas e pela leitura do Outlook. */

export interface OAuthAppProps {
  provider: OAuthProvider;
  profileId: string;
  /** Endereço de retorno que o cadastro do aplicativo precisa ter. */
  returnUrl: string;
  /** O que dá para fazer sem a conta do Azure que a Microsoft exige. */
  withoutAzure?: ReactNode;
}

export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
      {children}
    </a>
  );
}

const STEPS: Record<OAuthProvider, ReactNode[]> = {
  google: [
    <>
      Com a conta do Google onde fica a sua agenda, abra a <Out href="https://console.cloud.google.com/auth/overview/personal">criação do aplicativo no modo pessoal</Out> (Personal mode). Nele, só a sua conta consegue conectar, e o Google não exige verificação.
    </>,
    <>Em “Application type”, escolha “Web application”. Em “Authorized redirect URIs”, cole o endereço de retorno abaixo, sem mudar nada.</>,
    <>Aceite os termos e clique em “Continue”. Copie o “Client ID” e o “Client secret” antes de fechar a janela: o segredo não aparece de novo.</>,
    <>
      No mesmo projeto, <Out href="https://console.cloud.google.com/flows/enableapi?apiid=calendar-json.googleapis.com">ative a Google Calendar API</Out>. O uso é gratuito.
    </>,
  ],
  microsoft: [
    <>
      Entre no <Out href="https://entra.microsoft.com">Centro de administração do Microsoft Entra</Out> e abra “Registros do aplicativo” › “Novo registro”.
    </>,
    <>Em “Tipos de conta com suporte”, escolha “Qualquer locatário do Entra ID + contas pessoais da Microsoft” e clique em “Registrar”.</>,
    <>Em “Gerenciar” › “Autenticação” › “Adicionar URI de Redirecionamento”, escolha “Web”, cole o endereço de retorno abaixo e clique em “Configurar”.</>,
    <>Na página “Visão geral”, copie o “ID do aplicativo (cliente)”.</>,
    <>Em “Certificados e segredos” › “Segredos do cliente”, crie um “Novo segredo do cliente” e copie o valor na hora: ele não aparece de novo. Vale por até 24 meses; quando vencer, crie outro e troque aqui.</>,
  ],
};

function AppForm({ provider, profileId, clientId, saveLabel }: { provider: OAuthProvider; profileId: string; clientId: string; saveLabel: string }) {
  const [state, action] = useActionState(saveOAuthAppAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const [idLabel, secretLabel] = provider === "google" ? ["ID do cliente (Client ID)", "Chave secreta (Client secret)"] : ["ID do aplicativo (cliente)", "Valor do segredo do cliente"];
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="provider" value={provider} />
      <Field label={idLabel} htmlFor="clientId" error={e("clientId")}>
        <Input
          id="clientId"
          name="clientId"
          autoComplete="off"
          spellCheck={false}
          maxLength={300}
          placeholder={provider === "google" ? "000000000000-abc….apps.googleusercontent.com" : "00000000-0000-0000-0000-000000000000"}
          defaultValue={pickValue(state, "clientId", clientId)}
          aria-invalid={e("clientId") ? true : undefined}
        />
      </Field>
      <Field label={secretLabel} htmlFor="clientSecret" error={e("clientSecret")} hint="O Farol guarda com criptografia, e o valor nunca volta para a tela.">
        <Input id="clientSecret" name="clientSecret" type="password" autoComplete="off" spellCheck={false} maxLength={300} aria-invalid={e("clientSecret") ? true : undefined} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Salvando…">
          <KeyRound aria-hidden /> {saveLabel}
        </SubmitButton>
        {/* Um erro de campo já aparece junto dele. */}
        {state?.ok || !state?.fieldErrors ? <FormMessage state={state} /> : null}
      </div>
    </form>
  );
}

/** Passo a passo do cadastro do aplicativo, com o endereço de retorno e o formulário. */
export function OAuthAppSetup({ provider, profileId, returnUrl, withoutAzure, clientId = "", saveLabel = "Salvar aplicativo" }: OAuthAppProps & { clientId?: string; saveLabel?: string }) {
  return (
    <div className="flex flex-col gap-5">
      {provider === "microsoft" ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="Precisa de uma conta do Azure com assinatura ativa">
          A Microsoft só deixa registrar aplicativos num diretório do Azure: uma conta do Outlook.com sozinha não basta. {withoutAzure}
        </Notice>
      ) : null}
      <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
        {STEPS[provider].map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <Field label="Endereço de retorno" htmlFor="returnUrl">
        <div className="flex items-center gap-2">
          <Input id="returnUrl" readOnly value={returnUrl} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
          <CopyButton text={returnUrl} name="endereço de retorno" variant="secondary" size="md" className="shrink-0" />
        </div>
      </Field>
      <AppForm provider={provider} profileId={profileId} clientId={clientId} saveLabel={saveLabel} />
    </div>
  );
}

/** Aplicativo em uso, com a troca e a remoção recolhidas. */
export function OAuthAppDetails({ app, ...setup }: OAuthAppProps & { app: OAuthAppView }) {
  const { provider, profileId } = setup;
  const [removed, remove] = useActionState(removeOAuthAppAction, undefined);
  return (
    <Disclosure icon={<KeyRound />} title={app.own ? "Aplicativo de login" : "Usar um aplicativo seu"} summary={app.own ? <span className="break-all">{app.clientId}</span> : "Hoje, a conexão usa o aplicativo desta instalação."}>
      <div className="flex flex-col gap-5">
        <OAuthAppSetup {...setup} clientId={app.own ? app.clientId : ""} saveLabel={app.own ? "Trocar aplicativo" : "Salvar aplicativo"} />
        {app.own ? (
          <form action={remove} className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <input type="hidden" name="_profileId" value={profileId} />
            <input type="hidden" name="provider" value={provider} />
            <ConfirmSubmit confirmLabel="Confirmar: remover aplicativo">Remover aplicativo</ConfirmSubmit>
            <FormMessage state={removed} />
          </form>
        ) : null}
      </div>
    </Disclosure>
  );
}

/** Como terminou a volta da página de login. */
export function ReturnMessage({ tone, children }: { tone: "success" | "warning"; children: ReactNode }) {
  return (
    <div role="status">
      <Notice tone={tone} icon={tone === "success" ? <CircleCheck /> : <Info />}>
        {children}
      </Notice>
    </div>
  );
}
