import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Download, FileLock2, ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { PRIVACY_POLICY_VERSION } from "@/modules/auth/consent";
import { requireUser } from "@/modules/auth/dal";
import { APPLICATION_CONSENT_KINDS, APPLICATION_CONSENTS } from "@/modules/applications/consent";
import { ACCOUNT_DELETE_CONFIRMATION } from "@/modules/account/service";
import { CALENDAR_CONSENTS } from "@/modules/calendars/consent";
import { NOTICE_CONSENTS } from "@/modules/notifications/consent";
import { REPLIES_PAGE } from "@/modules/replies/catalog";
import { MAILBOX_CONSENTS } from "@/modules/replies/consent";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { DeleteAccountForm, RevokeConsentForm, type RevocableConsent } from "@/components/settings/privacy-forms";
import { AiConsentForm, AiDataLists } from "@/components/ai/consent-form";
import { AI_DATA_NEVER_SENT, AI_DATA_SENT } from "@/modules/ai/consent";
import { aiConsentViews } from "@/modules/ai/views";

export const metadata: Metadata = { title: "Privacidade e dados" };

const CONSENT_LABELS: Record<string, string> = {
  privacy_policy: "Política de privacidade",
  guardian_authorization: "Autorização do responsável legal",
  automated_search: "Buscas automáticas de vagas",
  automated_event_search: "Buscas automáticas de eventos",
  email_alerts: "Alertas de vagas por e-mail",
  browser_extension: APPLICATION_CONSENTS.browser_extension.label,
  email_sending: APPLICATION_CONSENTS.email_sending.label,
  automation: APPLICATION_CONSENTS.automation.label,
  notice_push: NOTICE_CONSENTS.push.label,
  notice_email: NOTICE_CONSENTS.email.label,
  notice_telegram: NOTICE_CONSENTS.telegram.label,
  calendar_google: CALENDAR_CONSENTS.google.label,
  calendar_microsoft: CALENDAR_CONSENTS.microsoft.label,
  mailbox_google: MAILBOX_CONSENTS.google.label,
  mailbox_microsoft: MAILBOX_CONSENTS.microsoft.label,
  ai_processing: "Uso de IA com os dados do perfil",
};

/** Consentimentos que a pessoa revoga daqui mesmo (os demais têm fluxo próprio). */
const REVOCABLE = new Set<string>([
  "automated_search",
  "automated_event_search",
  "email_alerts",
  "notice_push",
  "notice_email",
  "notice_telegram",
  "calendar_google",
  "calendar_microsoft",
  "mailbox_google",
  "mailbox_microsoft",
  ...APPLICATION_CONSENT_KINDS,
] satisfies RevocableConsent[]);

export default async function PrivacyPage() {
  const user = await requireUser();
  const [consents, profiles, counts, aiConsents] = await Promise.all([
    prisma.consent.findMany({ where: { userId: user.id }, orderBy: { grantedAt: "desc" } }),
    prisma.profile.findMany({ where: { userId: user.id }, select: { id: true, label: true }, orderBy: { createdAt: "asc" } }),
    Promise.all([
      prisma.document.count({ where: { profile: { userId: user.id } } }),
      prisma.resume.count({ where: { profile: { userId: user.id } } }),
      prisma.auditLog.count({ where: { userId: user.id } }),
      prisma.searchOperation.count({ where: { profile: { userId: user.id } } }),
      prisma.opportunityMatch.count({ where: { profile: { userId: user.id } } }),
      prisma.application.count({ where: { profile: { userId: user.id } } }),
      prisma.savedEvent.count({ where: { profile: { userId: user.id } } }),
    ]),
    aiConsentViews(user.id),
  ]);
  const profileLabel = new Map(profiles.map((p) => [p.id, p.label]));
  const [docCount, resumeCount, auditCount, operationCount, matchCount, applicationCount, savedEventCount] = counts;

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Privacidade e dados"
        description="Seus direitos como titular (LGPD, art. 18): acesso, correção, portabilidade, revogação de consentimento e exclusão."
      />
      <div className="flex flex-col gap-6">
        <Panel title="O que fica guardado">
          <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-fg-muted">
            <p>
              Conta, {profiles.length} {profiles.length === 1 ? "perfil" : "perfis"}, {resumeCount} {resumeCount === 1 ? "currículo" : "currículos"},{" "}
              {docCount} {docCount === 1 ? "documento" : "documentos"}, {operationCount} {operationCount === 1 ? "operação de busca" : "operações de busca"},{" "}
              {matchCount} {matchCount === 1 ? "vaga encontrada" : "vagas encontradas"}, {applicationCount} {applicationCount === 1 ? "candidatura" : "candidaturas"},{" "}
              {savedEventCount} {savedEventCount === 1 ? "evento salvo" : "eventos salvos"} e {auditCount} registros de auditoria. Tudo fica no banco de dados desta
              instalação do Farol; e-mail de contato, telefone, endereço, contato do responsável, segredo do autenticador, chaves de API, endereços de agendas .ics,
              endereços dos aparelhos que recebem avisos, token e conversa do Telegram, autorizações das agendas e do Outlook, respostas e e-mails das candidaturas, mensagens das
              empresas e arquivos são criptografados (AES-256-GCM).
            </p>
            <p>
              As buscas de vagas baixam listas públicas inteiras ou consultam APIs só com as palavras-chave e os locais das operações (cada fonte está em{" "}
              <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
                Integrações
              </Link>
              ): nenhum dado pessoal é enviado às fontes, e a comparação com o perfil acontece dentro do Farol. Alertas por
              e-mail só chegam se você instalar o script na sua conta do Google, e o Farol guarda só as vagas extraídas deles. A IA só recebe dados profissionais do
              perfil, e só depois da autorização dele (abaixo), pelos provedores e chaves que você cadastrar.
            </p>
            <p>
              As respostas das empresas só são reconhecidas se você ligar o{" "}
              <Link href={REPLIES_PAGE} className="text-accent hover:underline">
                Gmail ou o Outlook
              </Link>
              . No Gmail, quem lê é um script seu, que pergunta ao Farol quais empresas procurar e manda só as mensagens que combinam. No Outlook, a autorização alcança a caixa inteira:
              o Farol vê quem enviou, o assunto e a data das mensagens novas e abre só as que parecem falar de um processo seletivo. O que não for reconhecido é descartado sem ser
              guardado. Do que for, ficam quem enviou, o assunto e um trecho, até você conferir; sem conferência, por 90 dias. Nenhum e-mail vai para uma IA.
            </p>
            <p>
              As buscas de eventos leem listas e agendas públicas; ao OpenAgenda e, se você cadastrar a chave dela, à Tavily vai só o texto da busca (assunto, lugar e
              período). A Tavily pode usar esse texto para melhorar os serviços dela. Se você criar o endereço de assinatura do calendário, quem tiver esse endereço vê
              os eventos do perfil: use-o só nos seus aplicativos e troque-o se ele vazar.
            </p>
            <p>
              Se você conectar o Google Agenda ou o Outlook, os eventos salvos vão para um calendário do Farol na sua conta, sem as suas observações. No Google, a permissão
              alcança só esse calendário; na Microsoft, alcança todos os seus, mas o Farol só lê e muda o dele. Desconectar apaga a autorização daqui e a devolve ao Google; na
              Microsoft, que não oferece essa devolução, você também pode retirá-la na página da sua conta.
            </p>
            <p>
              Cada candidatura guarda uma cópia do que foi enviado: currículo, carta, respostas e, quando a extensão consegue, uma imagem da página depois do envio.
              Perguntas sobre raça, gênero, deficiência, religião e outros dados sensíveis nunca são respondidas nem guardadas pelo Farol. A extensão só lê a página de
              uma vaga quando você abre o painel dela ali ou começa a fila, e não lê senhas. O envio por e-mail sai da sua conta do Google, por um script seu que só tem
              permissão para enviar.
            </p>
            <p>
              Os avisos ficam só no Farol até você ligar um canal em{" "}
              <Link href="/configuracoes/notificacoes" className="text-accent hover:underline">
                Avisos fora do Farol
              </Link>
              . No celular e no computador, o serviço do navegador entrega o aviso criptografado, sem ver o texto; no e-mail e no Telegram, o texto passa pelo Google e
              pelo Telegram. A opção “Avisar sem dizer o assunto” vale para os três.
            </p>
            <p>
              <Link href="/privacidade" className="text-accent hover:underline">
                Ler a política de privacidade
              </Link>
            </p>
          </div>
        </Panel>

        <Panel
          id="ia"
          title="Uso de IA por perfil"
          description="Cada perfil autoriza à parte. Revogar interrompe na hora novos envios do perfil e cancela as tarefas na fila; o que já foi gerado continua salvo e pode ser excluído."
        >
          <div className="flex flex-col gap-5">
            <AiDataLists sent={AI_DATA_SENT} neverSent={AI_DATA_NEVER_SENT} />
            <p className="text-[13px] leading-relaxed text-fg-subtle">Para ler uma página de eventos achada na web, vão só o texto público dela e o da busca, sem dados do perfil.</p>
            <ul className="flex flex-col divide-y divide-line border-t border-line">
              {aiConsents.map((c) => (
                <li key={c.profileId} className="flex flex-col gap-3 py-4 last:pb-0">
                  <p className="text-[13px] font-medium text-fg">{c.profileLabel}</p>
                  <AiConsentForm view={c} showLists={false} />
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel title="Exportar meus dados" description="Arquivo JSON com conta, perfis (dados descriptografados), currículos e versões, metadados de documentos, operações de busca e rodadas, vagas encontradas, eventos salvos, cadastrados e encontrados com observações e lembretes, agendas (sem os endereços privados), estado das chaves de API (sem os segredos), alertas por e-mail (sem o token), análises, cartas e respostas da IA, candidaturas com respostas, envios, histórico, lembretes e mensagens das empresas, chamadas de IA e consumo (sem as chaves), consentimentos, notificações, canais e escolhas dos avisos (sem endereços e token), agendas e caixas de e-mail conectadas (sem as autorizações e o token) e auditoria.">
          <a href="/api/v1/account/export" className={buttonClass("secondary", "md")} download>
            <Download aria-hidden /> Baixar exportação (JSON)
          </a>
        </Panel>

        <Panel title="Consentimentos" bodyClassName="p-0">
          {consents.length ? (
            <ul className="divide-y divide-line">
              {consents.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13px]">
                  <FileLock2 className="size-4 text-fg-subtle" aria-hidden />
                  <span className="text-fg">{CONSENT_LABELS[c.kind] ?? c.kind}</span>
                  {c.profileId ? <Badge>{profileLabel.get(c.profileId) ?? "Perfil excluído"}</Badge> : null}
                  <span className="text-xs text-fg-subtle">
                    versão {c.version} · concedido em {formatDateTime(c.grantedAt)}
                  </span>
                  {c.revokedAt ? (
                    <Badge tone="warning">Revogado em {formatDateTime(c.revokedAt)}</Badge>
                  ) : c.kind === "privacy_policy" && c.version !== PRIVACY_POLICY_VERSION ? (
                    <Badge>Versão anterior</Badge>
                  ) : (
                    <Badge tone="success">Vigente</Badge>
                  )}
                  {!c.revokedAt && REVOCABLE.has(c.kind) && (c.profileId || c.kind.startsWith("notice_")) ? (
                    <div className="ml-auto">
                      <RevokeConsentForm kind={c.kind as RevocableConsent} profileId={c.profileId} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-[13px] text-fg-subtle">Nenhum consentimento registrado.</p>
          )}
        </Panel>

        <Panel title="Excluir um perfil">
          <p className="text-[13px] text-fg-muted">
            Cada perfil pode ser excluído separadamente (com currículos, documentos, operações, vagas encontradas, candidaturas, eventos, agendas e conexões) em <span className="text-fg">Perfis → perfil → Configurações</span>.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {profiles.map((p) => (
              <Link key={p.id} href={`/perfis/${p.id}/configuracoes`} className={buttonClass("ghost", "sm")}>
                {p.label}
              </Link>
            ))}
          </div>
        </Panel>

        <Panel title="Excluir conta" className="border-danger/25">
          <Notice tone="danger" icon={<ShieldAlert />} className="mb-5">
            Apaga definitivamente todos os perfis, currículos, versões, documentos (inclusive os arquivos), operações de busca, vagas encontradas, candidaturas com tudo o
            que foi enviado, eventos salvos e cadastrados, agendas, a assinatura do calendário, chaves de API, conexões da extensão, do Gmail, do Outlook e das agendas, respostas das empresas, alertas por e-mail, aparelhos e bot
            dos avisos, sessões, notificações, consentimentos e o histórico de auditoria. Não há como desfazer. Considere exportar os dados antes.
          </Notice>
          <DeleteAccountForm confirmation={ACCOUNT_DELETE_CONFIRMATION} />
        </Panel>
      </div>
    </>
  );
}
