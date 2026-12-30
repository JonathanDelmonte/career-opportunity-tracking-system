import type { Metadata } from "next";
import { ArrowLeft, Mail, MonitorSmartphone, ShieldCheck, TriangleAlert } from "lucide-react";
import { env } from "@/lib/env";
import { requireUser } from "@/modules/auth/dal";
import { ALERT_SITES } from "@/modules/alerts/parse";
import { alertsStatus, EMAIL_ALERTS_TERMS, EMAILS_PER_DAY, getAlertInbox, hasEmailAlertsConsent } from "@/modules/alerts/service";
import { minorWithoutGuardian } from "@/modules/operations/consent";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { noFetchSite } from "@/modules/opportunities/no-fetch";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { EmailAlertsSetup, type InboxView } from "@/components/settings/email-alerts";

export const metadata: Metadata = { title: "Alertas por e-mail" };

const SITE_HOSTS: Record<string, string> = {
  linkedin: "linkedin.com",
  indeed: "indeed.com",
  glassdoor: "glassdoor.com",
};

export default async function EmailAlertsPage() {
  const user = await requireUser();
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
        <PageHeader eyebrow="Integrações" title="Alertas de vagas por e-mail" actions={back} />
        <div className="surface">
          <EmptyState
            icon={<Mail />}
            title="Primeiro, crie um perfil"
            description="Os alertas chegam para um perfil, com a elegibilidade calculada pelos dados dele."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const [inbox, status, consented, minorBlocked] = await Promise.all([
    getAlertInbox(profile.id),
    alertsStatus(profile.id),
    hasEmailAlertsConsent(user.id, profile.id),
    minorWithoutGuardian(profile.id),
  ]);
  const appUrl = env().APP_URL;
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(appUrl);
  const view: InboxView | null = inbox && status
    ? {
        status,
        hint: inbox.tokenHint,
        createdAt: inbox.createdAt.toISOString(),
        lastReceivedAt: inbox.lastReceivedAt?.toISOString() ?? null,
        emailsReceived: inbox.emailsReceived,
        jobsFound: inbox.jobsFound,
        emailsWithoutJobs: inbox.emailsWithoutJobs,
      }
    : null;

  return (
    <>
      <PageHeader
        eyebrow={`Integrações · ${profile.label}`}
        title="Alertas de vagas por e-mail"
        description="LinkedIn, Indeed, Gupy, Catho e outros sites mandam alertas por e-mail, mas não oferecem API pública. Um script na sua própria conta do Google repassa ao Farol só esses alertas; as vagas entram em Oportunidades com a elegibilidade deste perfil."
        actions={back}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {local ? (
          <Notice tone="warning" icon={<MonitorSmartphone />} title="Este Farol está rodando só no seu computador">
            O Google só consegue enviar os alertas para um Farol publicado na internet (por exemplo, na Vercel). O endereço usado no script é {appUrl}; para usar os
            alertas, configure no Farol publicado (ou defina APP_URL com o endereço público).
          </Notice>
        ) : null}

        <Panel
          title="Configuração deste perfil"
          description={`Cada perfil tem o seu token. O token só permite enviar alertas para ${profile.label}; não dá acesso a nada no Farol.`}
        >
          <EmailAlertsSetup profileId={profile.id} appUrl={appUrl} inbox={view} consented={consented} terms={EMAIL_ALERTS_TERMS} minorBlocked={minorBlocked} />
        </Panel>

        <Panel title="O que acontece com os seus e-mails">
          <ul className="flex flex-col gap-2.5 text-[13px] leading-relaxed text-fg-muted">
            <li className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>
                O script roda na sua conta do Google e só envia os e-mails que os sites de vagas da lista REMETENTES mandaram. Nenhum outro e-mail sai da conta, nem as suas
                respostas a um alerta ou os que você encaminha.
              </span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>
                O Farol lê cada alerta na memória, extrai o endereço, o título e o resumo de cada vaga e descarta o resto. O e-mail em si (texto, remetente, assunto) não
                é guardado.
              </span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>
                As vagas recebidas ficam só neste perfil (canal privado). Desativar invalida o token na hora; as vagas já recebidas continuam em Oportunidades até você
                descartá-las ou excluir a conta.
              </span>
            </li>
            <li className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <span>Limite de {EMAILS_PER_DAY} e-mails por dia por perfil, para proteger o Farol de envios em excesso.</span>
            </li>
          </ul>
        </Panel>

        <Panel title="Sites reconhecidos" description="Links de vagas destes sites viram oportunidades. Links de busca, de perfil ou de configurações são ignorados.">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(ALERT_SITES).map(([key, label]) => (
                <Badge key={key} tone={SITE_HOSTS[key] && noFetchSite(SITE_HOSTS[key]) ? "neutral" : "accent"}>
                  {label}
                </Badge>
              ))}
            </div>
            <Notice tone="neutral" icon={<TriangleAlert />}>
              <p>
                O Farol não abre as páginas do LinkedIn, do Indeed e do Glassdoor (os termos desses sites não permitem leitura automatizada). Dessas vagas, ficam o título e o
                resumo que o próprio alerta traz. Quando uma interessar, abra o anúncio no site e cole o texto na página da vaga aqui: a elegibilidade, a análise e o currículo
                passam a usar o anúncio inteiro.
              </p>
              <p className="mt-2">
                Sem o país da vaga, o direito de trabalho fica “a confirmar” até você conferir no site. Links de rastreamento que escondem o endereço da vaga não são
                reconhecidos: o Farol nunca segue redirecionamentos de e-mail, para não registrar cliques que você não deu.
              </p>
            </Notice>
          </div>
        </Panel>
      </div>
    </>
  );
}
