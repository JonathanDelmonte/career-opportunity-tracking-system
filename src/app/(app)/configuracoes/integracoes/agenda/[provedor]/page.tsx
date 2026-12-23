import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, Copy, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { CALENDARS } from "@/modules/calendars/catalog";
import { CALENDAR_CONSENTS, hasCalendarConsent } from "@/modules/calendars/consent";
import { isReturnCode, type ReturnCode } from "@/modules/calendars/return-codes";
import { calendarView, type CalendarView } from "@/modules/calendars/service";
import { getCalendarFeed } from "@/modules/events/subscription";
import { noticeState } from "@/modules/notifications/settings";
import { oauthAppView } from "@/modules/oauth/apps";
import { isOAuthProvider, PROVIDERS, type OAuthProvider } from "@/modules/oauth/catalog";
import { appUrl, redirectUri } from "@/modules/oauth/flow";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { CalendarConnection, ReturnMessage } from "@/components/settings/calendar-connection";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";

type Props = { params: Promise<{ provedor: string }>; searchParams: Promise<{ volta?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { provedor } = await params;
  return { title: isOAuthProvider(provedor) ? CALENDARS[provedor].label : "Integrações" };
}

const FACTS: Record<OAuthProvider, string[]> = {
  google: [
    "A permissão alcança só os calendários criados pelo aplicativo: o Farol não vê os seus outros compromissos.",
    "Os eventos ficam num calendário separado, que você pode esconder, colorir ou apagar. A cor e os convidados que você ajustar num compromisso continuam quando o Farol o atualiza.",
    "Apagou um compromisso por lá? O Farol não o coloca de volta. Para tirá-lo daqui também, remova o evento dos salvos.",
    "O que você muda no Farol chega em segundos. O que muda na fonte do evento chega na rodada seguinte, a cada 30 minutos.",
    "As suas observações nunca vão.",
  ],
  microsoft: [
    "A Microsoft não oferece uma permissão só para um calendário: a autorização alcança todos os seus. O Farol cria um calendário próprio e só lê e muda o que está nele.",
    "Apagou um compromisso por lá? O Farol não o coloca de volta. Para tirá-lo daqui também, remova o evento dos salvos.",
    "O que você muda no Farol chega em segundos. O que muda na fonte do evento chega na rodada seguinte, a cada 30 minutos.",
    "As suas observações nunca vão.",
  ],
};

/** Onde a própria pessoa retira a autorização, sem passar pelo Farol. */
const WHERE_TO_REVOKE: Record<OAuthProvider, { label: string; href: string }[]> = {
  google: [{ label: "Apps vinculados à Conta do Google", href: "https://myaccount.google.com/linkedapps" }],
  microsoft: [
    { label: "Apps com acesso à conta pessoal", href: "https://account.microsoft.com/privacy/app-access" },
    { label: "Conta de empresa ou escola", href: "https://myapps.microsoft.com/" },
  ],
};

/** O que dizer na volta do login. Some quando a situação da conexão já mostra outra coisa. */
function returnText(code: ReturnCode, provider: OAuthProvider, view: CalendarView | null, now: Date): { tone: "success" | "warning"; text: string } | null {
  const { The, at, of } = PROVIDERS[provider];
  if (code === "conectada") return view && view.status !== "expired" && now.getTime() - view.connectedAt.getTime() < 10 * 60_000 ? { tone: "success", text: "Conta conectada. Os eventos salvos estão indo para o calendário." } : null;
  if (view && view.status !== "expired") return null;
  const texts: Record<Exclude<ReturnCode, "conectada">, string> = {
    negada: `A permissão não foi dada na página ${of}, então nada foi conectado.`,
    vencida: "O pedido de conexão venceu ou foi feito em outro navegador. Conecte de novo por aqui.",
    permissao: `Faltou a permissão do calendário. Conecte de novo e deixe a opção marcada na página ${of}.`,
    aplicativo: `${The} não reconheceu o ID ou a chave secreta. Confira os dois em “Aplicativo de login”, abaixo.`,
    recusada: `${The} não concluiu o pedido. Tente de novo; se repetir, confira o cadastro do aplicativo ${at}.`,
    falhou: `${The} não respondeu agora. Tente de novo em alguns minutos.`,
  };
  return { tone: "warning", text: texts[code] };
}

export default async function CalendarAccountPage({ params, searchParams }: Props) {
  const [{ provedor: provider }, { volta }] = await Promise.all([params, searchParams]);
  if (!isOAuthProvider(provider)) notFound();
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  const { label } = CALENDARS[provider];
  const back = (
    <ButtonLink href="/configuracoes/integracoes" variant="ghost">
      <ArrowLeft aria-hidden /> Integrações
    </ButtonLink>
  );
  if (!profile)
    return (
      <>
        <PageHeader eyebrow="Integrações" title={label} actions={back} />
        <div className="surface">
          <EmptyState
            icon={<CalendarDays />}
            title="Primeiro, crie um perfil"
            description="Cada perfil tem os seus eventos salvos e a sua conta conectada."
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
  const [app, view, consented, blocked, notices, feed] = await Promise.all([
    oauthAppView(profile.id, provider),
    calendarView(profile.id, provider, now),
    hasCalendarConsent(user.id, profile.id, provider),
    minorWithoutGuardian(profile.id),
    noticeState(user.id),
    getCalendarFeed(profile.id),
  ]);
  const message = isReturnCode(volta) ? returnText(volta, provider, view, now) : null;
  // O Google e a Microsoft só devolvem a pessoa a um endereço com HTTPS ou ao próprio computador.
  const reachable = /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$)/.test(appUrl());
  const feedInUse = feed?.lastReadAt && now.getTime() - feed.lastReadAt.getTime() < 7 * 86_400_000;

  return (
    <>
      <PageHeader
        eyebrow={`Integrações · ${profile.label}`}
        title={label}
        description="Os eventos salvos no Farol viram compromissos num calendário separado, na sua conta, e mudam lá quando mudam aqui."
        actions={back}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {message ? <ReturnMessage tone={message.tone}>{message.text}</ReturnMessage> : null}
        {reachable ? null : (
          <Notice tone="warning" icon={<MonitorSmartphone />} title="Este Farol não está num endereço seguro">
            Para conectar, {provider === "google" ? "o Google" : "a Microsoft"} exige HTTPS, e o endereço atual é {appUrl()}. Use o Farol publicado ou defina APP_URL com o endereço público.
          </Notice>
        )}
        {feedInUse ? (
          <Notice icon={<Copy />} title="A assinatura do calendário também está em uso">
            Se ela está no {label}, os eventos vão aparecer duas vezes. Remova a assinatura por lá ou desative o endereço em Lembretes e assinatura.
          </Notice>
        ) : null}
        <Panel title="Conexão deste perfil">
          <CalendarConnection
            key={`${profile.id}:${provider}`}
            provider={provider}
            profileId={profile.id}
            calendarName={`Farol: ${profile.label}`}
            app={app}
            returnUrl={redirectUri(provider)}
            view={view}
            consented={consented}
            terms={CALENDAR_CONSENTS[provider].terms}
            minorBlocked={blocked}
            defaultReminders={!notices.available.has("push") && !notices.available.has("telegram")}
            now={now}
          />
        </Panel>
        <Panel title="Como funciona">
          <ul className="flex flex-col gap-3 text-[13px] leading-relaxed text-fg-muted">
            {FACTS[provider].map((t) => (
              <li key={t} className="flex gap-2.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-line pt-4 text-[13px] leading-relaxed text-fg-muted">
            Você também pode retirar a autorização direto {PROVIDERS[provider].at}:{" "}
            {WHERE_TO_REVOKE[provider].map((l, i) => (
              <span key={l.href}>
                {i ? " · " : null}
                <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                  {l.label}
                </a>
              </span>
            ))}
            .
          </p>
        </Panel>
      </div>
    </>
  );
}
