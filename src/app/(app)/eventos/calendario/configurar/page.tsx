import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, MonitorSmartphone } from "lucide-react";
import { env } from "@/lib/env";
import { toTimeInput } from "@/lib/timezone";
import { requireUser } from "@/modules/auth/dal";
import { calendarPage, CALENDARS } from "@/modules/calendars/catalog";
import { calendarStatuses } from "@/modules/calendars/service";
import { calendarPrefs } from "@/modules/events/settings";
import { getCalendarFeed } from "@/modules/events/subscription";
import { OAUTH_PROVIDERS } from "@/modules/oauth/catalog";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { CalendarFeedSetup, CalendarPrefsForm } from "@/components/events/calendar-settings";
import { CalendarStatusBadge } from "@/components/settings/calendar-status-badge";

export const metadata: Metadata = { title: "Lembretes e assinatura" };

export default async function CalendarSettingsPage() {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile) redirect("/perfis/novo");
  const [prefs, feed, calendars] = await Promise.all([calendarPrefs(profile.id), getCalendarFeed(profile.id), calendarStatuses(profile.id)]);
  const { APP_URL } = env();
  // Só um endereço público e com HTTPS pode ser lido pelo Google e pelo Outlook.
  const reachable = /^https:\/\//.test(APP_URL) && !/^https:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(APP_URL);
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/eventos/calendario" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Calendário · {profile.label}
      </Link>
      <PageHeader title="Lembretes e assinatura" />
      <div className="flex flex-col gap-6">
        <CalendarPrefsForm
          profileId={profile.id}
          values={{ leadDays: prefs.leadDays, deadlineLeadDays: prefs.deadlineLeadDays, remindAt: toTimeInput(prefs.remindAtMinutes), timeZone: prefs.timeZone, notifyChanges: prefs.notifyChanges }}
        />
        <Panel
          title="Gravar direto na sua agenda"
          description="Com a conta conectada, os eventos salvos viram compromissos num calendário separado e mudam em segundos. Exige um cadastro no Google ou na Microsoft, que o Farol explica passo a passo."
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-line">
            {OAUTH_PROVIDERS.map((p) => (
              <li key={p}>
                <Link href={calendarPage(p)} className="group flex min-h-12 items-center gap-2 px-5 py-3 text-sm font-medium text-fg hover:bg-white/[0.02]">
                  {CALENDARS[p].label} <CalendarStatusBadge status={calendars[p]} />
                  <ChevronRight className="ml-auto size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel
          title="Assinar no Google Agenda, no Outlook ou no celular"
          description="Sem conectar conta: um endereço privado que esses aplicativos leem sozinhos. Os eventos salvos aparecem lá e mudam quando mudam aqui, sem as suas observações. Cada aplicativo relê no ritmo dele, às vezes só uma vez por dia; conte com os lembretes do Farol."
        >
          <div className="flex flex-col gap-5">
            {reachable ? null : (
              <Notice tone="warning" icon={<MonitorSmartphone />} title="Este Farol não está publicado na internet">
                O Google e o Outlook não conseguem ler o endereço {APP_URL}. Para assinar o calendário, use o Farol publicado (ou defina APP_URL com o endereço público, em HTTPS). Enquanto isso, baixe o arquivo .ics abaixo.
              </Notice>
            )}
            <CalendarFeedSetup
              profileId={profile.id}
              name={`Farol: ${profile.label}`}
              now={new Date().toISOString()}
              feed={feed ? { tokenHint: feed.tokenHint, includeApplications: feed.includeApplications, createdAt: feed.createdAt.toISOString(), lastReadAt: feed.lastReadAt?.toISOString() ?? null, readCount: feed.readCount } : null}
            />
          </div>
        </Panel>
        <Panel title="Baixar os eventos salvos" description="Um arquivo .ics com todos eles, para importar em qualquer calendário. É uma cópia do momento: não acompanha as mudanças.">
          <DownloadLink href={`/api/v1/eventos/exportar?perfil=${profile.id}`} className={buttonClass("secondary")}>
            Baixar arquivo .ics
          </DownloadLink>
        </Panel>
      </div>
    </div>
  );
}
