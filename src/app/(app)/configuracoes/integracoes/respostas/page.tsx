import type { Metadata } from "next";
import { ArrowLeft, MailSearch, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { oauthAppView } from "@/modules/oauth/apps";
import { appUrl, redirectUri } from "@/modules/oauth/flow";
import { isReturnCode, returnProblem, type ReturnCode } from "@/modules/oauth/return-codes";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { hasMailboxConsent, MAILBOX_CONSENTS } from "@/modules/replies/consent";
import { mailboxViews, type MailboxView } from "@/modules/replies/mailboxes";
import { PENDING_DAYS } from "@/modules/replies/service";
import { LOOKBACK_DAYS } from "@/modules/replies/terms";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { MailboxStatusBadge } from "@/components/settings/mailbox-status-badge";
import { ReturnMessage } from "@/components/settings/oauth-app";
import { GmailReplies, OutlookReplies } from "@/components/settings/reply-mailboxes";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Respostas das empresas" };
// “Ler agora” lê a caixa dentro da própria ação.
export const maxDuration = 60;

const FACTS = [
  "O Farol só reconhece o que tem ligação com uma candidatura sua: o domínio da empresa, a conversa que você começou, o link ou o nome da vaga. O resto é descartado na hora, sem ser guardado.",
  `Nada muda sozinho. Cada mensagem espera por você em Candidaturas, com o motivo da ligação e a etapa sugerida. Sem conferência, ela sai em ${PENDING_DAYS} dias.`,
  "Ficam guardados, criptografados, quem enviou, o assunto e um trecho do texto. O e-mail inteiro continua só na sua caixa.",
  "O Farol não envia, não apaga e não marca nada no seu e-mail, e nenhuma mensagem vai para uma IA.",
  "Mensagem no spam, remetente não confirmado ou endereço comum se passando por empresa aparecem com um alerta.",
];

/** O que dizer na volta do login da Microsoft. Some quando a situação da conexão já mostra outra coisa. */
function returnText(code: ReturnCode, view: MailboxView | undefined, now: Date): { tone: "success" | "warning"; text: string } | null {
  const live = view && view.status !== "expired";
  if (code === "conectada") return live && now.getTime() - view.connectedAt.getTime() < 10 * 60_000 ? { tone: "success", text: `Conta conectada. O Farol está lendo as mensagens dos últimos ${LOOKBACK_DAYS} dias.` } : null;
  return live ? null : { tone: "warning", text: returnProblem(code, "microsoft", "de ler o e-mail") };
}

export default async function RepliesPage({ searchParams }: { searchParams: Promise<{ volta?: string | string[] }> }) {
  const [user, { volta }] = await Promise.all([requireUser(), searchParams]);
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  const back = (
    <ButtonLink href="/configuracoes/integracoes" variant="ghost">
      <ArrowLeft aria-hidden /> Integrações
    </ButtonLink>
  );
  if (!profile)
    return (
      <>
        <PageHeader eyebrow="Integrações" title="Respostas das empresas" actions={back} />
        <div className="surface">
          <EmptyState
            icon={<MailSearch />}
            title="Primeiro, crie um perfil"
            description="As respostas são reconhecidas pelas candidaturas de cada perfil."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const now = new Date();
  const [views, google, microsoft, minorBlocked, app] = await Promise.all([
    mailboxViews(profile.id, now),
    hasMailboxConsent(user.id, profile.id, "google"),
    hasMailboxConsent(user.id, profile.id, "microsoft"),
    minorWithoutGuardian(profile.id),
    oauthAppView(profile.id, "microsoft"),
  ]);
  const message = isReturnCode(volta) ? returnText(volta, views.microsoft, now) : null;
  const url = appUrl();
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);
  const common = { profileId: profile.id, minorBlocked, now };

  return (
    <>
      <PageHeader
        eyebrow={`Integrações · ${profile.label}`}
        title="Respostas das empresas"
        description="O Farol reconhece no seu e-mail as respostas às suas candidaturas, como confirmações, testes, entrevistas, propostas e negativas, e espera você conferir cada uma."
        actions={back}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {message ? <ReturnMessage tone={message.tone}>{message.text}</ReturnMessage> : null}
        {minorBlocked ? <GuardianNotice profileId={profile.id}>Sem ela, o Farol não lê e-mails deste perfil. Colar um e-mail na página da candidatura continua funcionando.</GuardianNotice> : null}
        {local ? (
          <Notice tone="warning" icon={<MonitorSmartphone />} title="Este Farol está rodando só no seu computador">
            O script do Gmail roda no Google e só alcança um Farol publicado na internet. O endereço usado nele é {url}; para usar o Gmail, configure no Farol publicado ou defina APP_URL com o endereço público.
          </Notice>
        ) : null}
        <Panel title="Gmail" actions={views.google ? <MailboxStatusBadge provider="google" status={views.google.status} /> : undefined}>
          <GmailReplies key={profile.id} {...common} appUrl={url} view={views.google ?? null} consented={google} terms={MAILBOX_CONSENTS.google.terms} />
        </Panel>
        <Panel title="Outlook" actions={views.microsoft ? <MailboxStatusBadge provider="microsoft" status={views.microsoft.status} /> : undefined}>
          <OutlookReplies key={profile.id} {...common} app={app} returnUrl={redirectUri("microsoft")} view={views.microsoft ?? null} consented={microsoft} terms={MAILBOX_CONSENTS.microsoft.terms} />
        </Panel>
        <Panel title="Sem ligar o e-mail">
          <p className="text-[13px] leading-relaxed text-fg-muted">
            Funciona com qualquer caixa e não pede permissão nenhuma: na página da candidatura, em “E-mails da empresa”, cole a mensagem que chegou. O Farol lê o texto do mesmo jeito, sugere a etapa e a data da entrevista e espera você confirmar.
          </p>
        </Panel>
        <Panel title="Como funciona">
          <ul className="flex flex-col gap-3 text-[13px] leading-relaxed text-fg-muted">
            {FACTS.map((t) => (
              <li key={t} className="flex gap-2.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-line pt-4 text-[13px] leading-relaxed text-fg-muted">
            Você também pode tirar a permissão direto na conta:{" "}
            <a href="https://myaccount.google.com/linkedapps" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Google
            </a>{" "}
            ·{" "}
            <a href="https://account.microsoft.com/privacy/app-access" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Microsoft pessoal
            </a>{" "}
            ·{" "}
            <a href="https://myapps.microsoft.com/" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Microsoft de empresa ou escola
            </a>
            .
          </p>
        </Panel>
      </div>
    </>
  );
}
