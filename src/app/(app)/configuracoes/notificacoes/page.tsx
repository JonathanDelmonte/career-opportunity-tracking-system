import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ArrowLeft, BellOff, Mail, MessageCircle, Smartphone } from "lucide-react";
import { prisma } from "@/lib/db";
import { toTimeInput } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { CHANNELS, type Channel } from "@/modules/notifications/catalog";
import { hasNoticeConsent, NOTICE_CONSENTS } from "@/modules/notifications/consent";
import { listDevices, pushPublicKey } from "@/modules/notifications/push/service";
import { noticeState, profileChoices } from "@/modules/notifications/settings";
import { getTelegram } from "@/modules/notifications/telegram/service";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { listProfiles } from "@/modules/profiles/access";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { EmailNotices } from "@/components/settings/email-notices";
import { AccountNoticesForm, ProfileNoticesForm } from "@/components/settings/notice-choices";
import { PushDevices } from "@/components/settings/push-devices";
import { TelegramNotices, type TelegramView } from "@/components/settings/telegram-notices";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Avisos fora do Farol" };

const PATH = "/configuracoes/notificacoes";
const DEFAULT_QUIET = { from: 22 * 60, to: 7 * 60 };

function ChannelRow({ icon, title, detail, status, children }: { icon: ReactNode; title: string; detail: string; status: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3 px-5 py-5">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-ink-800 text-fg-muted [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
          {title} {status}
        </h3>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{detail}</p>
        <div className="mt-4">{children}</div>
      </div>
    </li>
  );
}

export default async function NoticeSettingsPage({ searchParams }: { searchParams: Promise<{ perfil?: string }> }) {
  const user = await requireUser();
  const [profiles, state, devices, telegram, consents, senders, publicKey, { perfil }] = await Promise.all([
    listProfiles(user.id),
    noticeState(user.id),
    listDevices(user.id),
    getTelegram(user.id),
    Promise.all(CHANNELS.map((c) => hasNoticeConsent(user.id, c))),
    prisma.emailSender.findMany({ where: { profile: { userId: user.id }, url: { not: null } }, orderBy: { createdAt: "asc" }, select: { status: true, profileId: true, profile: { select: { label: true } } } }),
    pushPublicKey(),
    searchParams,
  ]);
  const consented = Object.fromEntries(CHANNELS.map((c, i) => [c, consents[i]!])) as Record<Channel, boolean>;
  const bot: TelegramView | null = telegram
    ? { botUsername: telegram.botUsername, status: telegram.status === "ok" || telegram.status === "error" ? telegram.status : "pending", lastError: telegram.lastError, lastSentAt: telegram.lastSentAt }
    : null;
  const email = consented.email && state.emailProfileId !== null;
  const failing: Record<Channel, boolean> = { push: devices.length > 0 && devices.every((d) => d.lastError), telegram: bot?.status === "error", email: email && !state.available.has("email") };
  // Um canal com problema continua na tabela: a escolha volta a valer quando ele for consertado.
  const shown = CHANNELS.filter((c) => state.available.has(c) || failing[c]);
  const badge = (c: Channel, off = "Desligado") => (failing[c] ? <Badge tone="danger">Com problema</Badge> : state.available.has(c) ? <Badge tone="success">Ligado</Badge> : <Badge>{off}</Badge>);

  const profile = profiles.length > 1 ? profiles.find((p) => p.id === perfil) : undefined;
  const [own, minor] = profile ? await Promise.all([profileChoices(profile.id), minorWithoutGuardian(profile.id)]) : [null, false];
  const { rules } = state;
  const scopes = [{ id: null, label: "Todos os perfis" }, ...profiles.map((p) => ({ id: p.id, label: p.label }))];

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Avisos fora do Farol"
        description="Vagas novas, entrevistas, lembretes e problemas também no celular, no e-mail ou no Telegram. Tudo começa desligado: você escolhe por onde, o quê e quando."
        actions={
          <ButtonLink href="/notificacoes" variant="ghost">
            <ArrowLeft aria-hidden /> Notificações
          </ButtonLink>
        }
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel title="Por onde avisar" bodyClassName="p-0">
          <ul className="divide-y divide-line">
            <ChannelRow icon={<Smartphone />} title="Celular e computador" detail="O aviso aparece na tela mesmo com o Farol fechado. Cada aparelho é ligado nele mesmo." status={badge("push")}>
              <PushDevices devices={devices} publicKey={publicKey} consented={consented.push} terms={NOTICE_CONSENTS.push.terms} now={new Date()} />
            </ChannelRow>
            <ChannelRow icon={<Mail />} title="E-mail" detail="Um resumo por dia, com o que é urgente na hora." status={badge("email")}>
              <EmailNotices
                to={user.email}
                senders={senders.map((s) => ({ profileId: s.profileId, label: s.profile.label, working: s.status === "ok" }))}
                current={state.emailProfileId}
                consented={consented.email}
                terms={NOTICE_CONSENTS.email.terms}
              />
            </ChannelRow>
            <ChannelRow icon={<MessageCircle />} title="Telegram" detail="Mensagens de um bot só seu, criado em dois minutos e de graça." status={badge("telegram", bot ? "Falta terminar" : undefined)}>
              <TelegramNotices telegram={bot} consented={consented.telegram} terms={NOTICE_CONSENTS.telegram.terms} now={new Date()} />
            </ChannelRow>
          </ul>
          <p className="border-t border-line px-5 py-4 text-xs leading-relaxed text-fg-subtle">
            O WhatsApp não está aqui: para um programa mandar mensagens, a Meta exige uma conta comercial, um número só para isso e modelos de mensagem aprovados, e cobra por aviso entregue.
          </p>
        </Panel>

        {shown.length ? (
          <section aria-label="O que avisar e quando" className="flex flex-col gap-4">
            {profiles.length > 1 ? (
              <nav aria-label="Escolhas de" className="flex flex-wrap gap-1.5">
                {scopes.map((s) => {
                  const active = (profile?.id ?? null) === s.id;
                  return (
                    <Link
                      key={s.id ?? "todos"}
                      href={s.id ? `${PATH}?perfil=${s.id}` : PATH}
                      scroll={false}
                      aria-current={active ? "page" : undefined}
                      className={cn("inline-flex h-9 items-center rounded-lg px-3 text-sm transition-colors", active ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg")}
                    >
                      {s.label}
                    </Link>
                  );
                })}
              </nav>
            ) : null}
            {profile ? (
              <>
                {minor ? <GuardianNotice profileId={profile.id}>Até ela ser registrada, nenhum aviso deste perfil sai do Farol.</GuardianNotice> : null}
                <ProfileNoticesForm key={profile.id} profileId={profile.id} label={profile.label} choices={own} account={state.choices} shown={shown} />
              </>
            ) : (
              <AccountNoticesForm
                choices={state.choices}
                shown={shown}
                values={{
                  emailMode: rules.emailMode,
                  digestAt: toTimeInput(rules.digestMinutes),
                  quiet: rules.quietFrom !== null && rules.quietTo !== null,
                  quietFrom: toTimeInput(rules.quietFrom ?? DEFAULT_QUIET.from),
                  quietTo: toTimeInput(rules.quietTo ?? DEFAULT_QUIET.to),
                  timeZone: rules.timeZone,
                  discreet: state.discreet,
                  searchReport: state.searchReport,
                }}
              />
            )}
          </section>
        ) : (
          <div className="surface">
            <EmptyState icon={<BellOff />} title="Nada sai do Farol por enquanto" description="Ligue um dos canais acima para escolher os assuntos, os horários e o que cada perfil avisa." />
          </div>
        )}
      </div>
    </>
  );
}
