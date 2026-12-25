import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ArrowLeft, MailCheck, ShieldCheck } from "lucide-react";
import { APPLICATION_CONSENTS, hasApplicationConsent, minorWithoutGuardian } from "@/modules/applications/consent";
import { getEmailSender } from "@/modules/applications/email/service";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { GmailSetup, type SenderView } from "@/components/settings/gmail-setup";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Envio pelo Gmail" };

const FACTS = [
  "O script roda na sua conta do Google e a única permissão dele é enviar e-mails como você. Ele não lê, não apaga e não procura nada na sua caixa de entrada.",
  "Cada pedido vai assinado com o segredo do script e vale por 10 minutos. Por isso o acesso pode ficar em “Qualquer pessoa”: sem a assinatura, o script recusa.",
  "O Farol passa ao script o destinatário, o assunto, o texto, o currículo e a carta da candidatura aprovada. O que foi enviado fica guardado na candidatura.",
  "Se a resposta do Google se perder no caminho, o Farol não repete o envio: ele pergunta a você, para a empresa não receber duas vezes.",
];

export default async function GmailPage() {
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
        <PageHeader eyebrow="Integrações" title="Envio pelo Gmail" actions={back} />
        <div className="surface">
          <EmptyState
            icon={<MailCheck />}
            title="Primeiro, crie um perfil"
            description="Os e-mails saem com o currículo e a carta de uma pessoa."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const [row, consented, blocked] = await Promise.all([getEmailSender(profile.id), hasApplicationConsent(user.id, profile.id, "email_sending"), minorWithoutGuardian(profile.id)]);
  const sender: SenderView | null = row
    ? {
        status: row.status === "ok" || row.status === "error" ? row.status : "pending",
        lastError: row.lastError,
        verifiedAt: row.verifiedAt,
        remainingQuota: row.remainingQuota,
        sentCount: row.sentCount,
        lastSentAt: row.lastSentAt,
      }
    : null;

  return (
    <>
      <PageHeader
        eyebrow={`Integrações · ${profile.label}`}
        title="Envio pelo Gmail"
        description="Quando a vaga pede currículo por e-mail, o Farol escreve a mensagem, você confere e aprova, e ela sai da sua própria conta com o currículo em anexo."
        actions={back}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel title="Conexão deste perfil">
          <GmailSetup
            key={profile.id}
            profileId={profile.id}
            sender={sender}
            consented={consented}
            terms={APPLICATION_CONSENTS.email_sending.terms}
            minorBlocked={blocked}
            now={new Date()}
          />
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
            Pelo Apps Script, uma conta gratuita do Google envia para até 100 destinatários por dia. Quantas candidaturas saem por dia quem decide é você, em{" "}
            <Link href="/configuracoes/automacao" className="text-accent hover:underline">
              Limites de automação
            </Link>
            .
          </p>
        </Panel>
      </div>
    </>
  );
}
