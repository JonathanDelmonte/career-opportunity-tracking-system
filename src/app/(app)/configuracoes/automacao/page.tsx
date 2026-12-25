import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { CircleAlert, CirclePause, SlidersHorizontal } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { toTimeInput } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { automationRequirements } from "@/modules/applications/configure";
import { APPLICATION_CONSENTS, hasApplicationConsent, minorWithoutGuardian } from "@/modules/applications/consent";
import { usage } from "@/modules/applications/limits";
import { applicationSettings, recentSends } from "@/modules/applications/settings";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { ResumeSending } from "@/components/applications/resume-sending";
import { AutomationForm } from "@/components/settings/automation-form";
import { LimitsForm, PauseSending } from "@/components/settings/limits-form";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";

export const metadata: Metadata = { title: "Limites de automação" };
// Retomar os envios manda logo depois da resposta os e-mails que esperavam, dentro deste limite.
export const maxDuration = 300;

function Used({ label, value, limit }: { label: string; value: number; limit: number }) {
  const share = Math.min(100, (value / limit) * 100);
  return (
    <div className="flex min-w-0 flex-col gap-2 bg-ink-900 px-5 py-4">
      <p className="text-[13px] text-fg-subtle">{label}</p>
      <p className="num text-xl font-semibold leading-none text-fg">
        {value} <span className="text-[13px] font-normal text-fg-subtle">de {limit}</span>
      </p>
      <Meter value={share} label={`${label}: ${value} de ${limit}`} tone={share >= 100 ? "warning" : "accent"} />
    </div>
  );
}

export default async function AutomationPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const user = await requireUser();
  const [profiles, activeId, { aba }] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader eyebrow="Configurações" title="Limites de automação" />
        <div className="surface">
          <EmptyState
            icon={<SlidersHorizontal />}
            title="Primeiro, crie um perfil"
            description="Os limites e os critérios valem para as candidaturas de uma pessoa."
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
  const automatic = aba === "automatico";
  const [settings, records, needs, consent, blocked, person] = await Promise.all([
    applicationSettings(profile.id),
    recentSends(profile.id, now),
    automationRequirements(user.id, profile.id),
    hasApplicationConsent(user.id, profile.id, "automation"),
    minorWithoutGuardian(profile.id),
    loadProfileAggregate(user.id, profile.id),
  ]);
  const used = usage(settings, records, now);
  const missing = [
    ...(needs.ai ? [] : [{ text: "Configurar um provedor de IA e autorizar o uso neste perfil: é a nota da IA que escolhe as vagas.", href: "/configuracoes/provedores-ia", label: "Provedores de IA" }]),
    ...(needs.resume ? [] : [{ text: "Criar um currículo: os personalizados partem dele.", href: "/curriculos", label: "Currículos" }]),
    ...(needs.operations ? [] : [{ text: "Ter uma operação de busca automática: é ela que traz as vagas.", href: "/operacoes", label: "Operações" }]),
  ];
  const tabs = [
    { href: "/configuracoes/automacao", label: "Limites de envio", active: !automatic },
    { href: "/configuracoes/automacao?aba=automatico", label: "Modo automático", active: automatic, state: settings.autoEnabled ? "ligado" : "desligado" },
  ];

  return (
    <>
      <PageHeader
        eyebrow={`Configurações · ${profile.label}`}
        title="Limites de automação"
        description="Quantas candidaturas podem sair pelo Farol, em que dias e horários, e o que ele pode preparar sozinho."
        actions={settings.pausedAt ? null : <PauseSending profileId={profile.id} />}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {settings.pausedAt ? (
          <Notice tone="warning" icon={<CirclePause />} title="Os envios estão em pausa">
            <p>{settings.pausedReason ?? "Nada sai pelo Farol até você retomar."}</p>
            <div className="mt-3">
              <ResumeSending profileId={profile.id} />
            </div>
          </Notice>
        ) : null}

        <section aria-label="Uso dos limites" className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
          <Used label="Candidaturas hoje" value={used.today} limit={settings.dailyLimit} />
          <Used label="Nos últimos 7 dias" value={used.week} limit={settings.weeklyLimit} />
        </section>

        <nav aria-label="Seções" className="flex gap-1.5 border-b border-line pb-3">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors",
                t.active ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
              )}
            >
              {t.label}
              {t.state ? <span className={cn("text-xs font-normal", settings.autoEnabled ? "text-success" : "text-fg-subtle")}>{t.state}</span> : null}
            </Link>
          ))}
        </nav>

        {automatic ? (
          <>
            {missing.length ? (
              <Notice tone="warning" icon={<CircleAlert />} title="Antes de ligar, falta">
                <ul className="mt-1 flex flex-col gap-1.5">
                  {missing.map((m) => (
                    <li key={m.href}>
                      {m.text}{" "}
                      <Link href={m.href} className="whitespace-nowrap text-accent hover:underline">
                        Abrir {m.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : settings.autoEnabled ? (
              <p className="text-[13px] text-fg-muted">
                {settings.autoLastRunAt
                  ? `Última rodada: ${formatDateTime(settings.autoLastRunAt, "pt-BR", settings.timeZone)}. As candidaturas preparadas aparecem em `
                  : "Começa na próxima rodada de buscas, em até 30 minutos. As candidaturas preparadas aparecem em "}
                <Link href="/candidaturas" className="text-accent hover:underline">
                  Candidaturas
                </Link>
                , esperando a sua aprovação.
              </p>
            ) : null}
            <AutomationForm
              key={profile.id}
              profileId={profile.id}
              values={{
                enabled: settings.autoEnabled,
                dailyMax: settings.autoDailyMax,
                operationMax: settings.autoOperationMax,
                coverLetter: settings.autoCoverLetter,
                sendEmail: settings.autoSendEmail,
                criteria: settings.criteria,
              }}
              hasConsent={consent}
              consentTerms={APPLICATION_CONSENTS.automation.terms}
              minorBlocked={blocked}
              unattended={person.age === null ? "no_birth_date" : person.age < 18 ? "minor" : needs.email ? "ok" : "no_gmail"}
            />
          </>
        ) : (
          <LimitsForm
            key={profile.id}
            profileId={profile.id}
            values={{
              dailyLimit: settings.dailyLimit,
              weeklyLimit: settings.weeklyLimit,
              sourceDailyLimit: settings.sourceDailyLimit,
              operationDailyLimit: settings.operationDailyLimit,
              minIntervalMinutes: settings.minIntervalMinutes,
              maxErrors: settings.maxErrors,
              weekdays: settings.weekdays,
              windowStart: toTimeInput(settings.windowStart),
              windowEnd: toTimeInput(settings.windowEnd),
              timeZone: settings.timeZone,
              formAutoSubmit: settings.formAutoSubmit,
            }}
            minorBlocked={blocked}
          />
        )}
      </div>
    </>
  );
}
