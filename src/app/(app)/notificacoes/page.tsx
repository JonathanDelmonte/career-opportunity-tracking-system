import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { Bell, BellOff, BellRing, Briefcase, CalendarDays, Check, CheckCheck, Cpu, FileText, Info, Radar, Send, ShieldAlert, Unplug, UserRound } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { listNotifications } from "@/modules/notifications/service";
import { markAllNotificationsReadAction, markNotificationReadAction, openNotificationAction } from "@/modules/notifications/actions";
import { listProfiles } from "@/modules/profiles/access";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { Button, ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Notificações" };

const LIMIT = 100;

type NotificationStyle = { icon: ReactNode; label: string; alert?: boolean };

const TYPE: Record<string, NotificationStyle> = {
  security: { icon: <ShieldAlert />, label: "Segurança", alert: true },
  system: { icon: <Info />, label: "Sistema" },
  profile: { icon: <UserRound />, label: "Perfil" },
  resume: { icon: <FileText />, label: "Currículo" },
  opportunity: { icon: <Briefcase />, label: "Vagas" },
  operation: { icon: <Radar />, label: "Operações" },
  source: { icon: <Unplug />, label: "Fontes" },
  ai: { icon: <Cpu />, label: "IA" },
  application: { icon: <Send />, label: "Candidatura" },
  event: { icon: <CalendarDays />, label: "Eventos" },
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string }> }) {
  const user = await requireUser();
  const unreadOnly = (await searchParams).filtro === "nao-lidas";
  const [profiles, items, unread, total] = await Promise.all([
    listProfiles(user.id),
    listNotifications(user.id, { unreadOnly, take: LIMIT }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.notification.count({ where: { userId: user.id } }),
  ]);
  const now = new Date();
  // Com mais de uma pessoa na conta, cada aviso diz de quem é.
  const labels = new Map(profiles.length > 1 ? profiles.map((p) => [p.id, p.label]) : []);
  const tabs = [
    { href: "/notificacoes", label: "Todas", count: total, active: !unreadOnly },
    { href: "/notificacoes?filtro=nao-lidas", label: "Não lidas", count: unread, active: unreadOnly },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Visão geral"
        title="Notificações"
        description="Avisos da conta, das buscas, das candidaturas e dos eventos: envios, erros, entrevistas, lembretes e mudanças. Você pode receber os que escolher no celular, no e-mail ou no Telegram."
        actions={
          <>
            <ButtonLink href="/configuracoes/notificacoes" size="sm" variant="ghost">
              <BellRing aria-hidden /> Avisos fora do Farol
            </ButtonLink>
            {unread > 0 ? (
              <form action={markAllNotificationsReadAction}>
                <Button type="submit" size="sm">
                  <CheckCheck /> Marcar todas como lidas
                </Button>
              </form>
            ) : null}
          </>
        }
      />

      <nav aria-label="Filtro" className="mb-4 inline-flex rounded-lg border border-line bg-ink-900 p-0.5">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors",
              t.active ? "bg-white/[0.07] text-fg" : "text-fg-muted hover:text-fg",
            )}
          >
            {t.label}
            <span className="text-xs text-fg-subtle num">{t.count}</span>
          </Link>
        ))}
      </nav>

      {items.length ? (
        <ul className="surface divide-y divide-line">
          {items.map((n) => {
            const type: NotificationStyle = TYPE[n.type] ?? { icon: <Bell />, label: "Aviso" };
            const isUnread = !n.readAt;
            const profile = n.profileId ? labels.get(n.profileId) : null;
            return (
              <li key={n.id} className="flex gap-3 px-5 py-4">
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border [&_svg]:size-4",
                    type.alert ? "border-warning/25 bg-warning/10 text-warning" : "border-line bg-ink-800 text-fg-subtle",
                  )}
                >
                  {type.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-start gap-2 text-sm">
                    {isUnread ? <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent" role="img" aria-label="Não lida" /> : null}
                    <span className={isUnread ? "font-medium text-fg" : "text-fg-muted"}>{n.title}</span>
                  </p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">{n.body}</p>
                  <p className="mt-1 text-xs text-fg-subtle">
                    {type.label}
                    {profile ? ` · ${profile}` : ""} ·{" "}
                    <time dateTime={n.createdAt.toISOString()} title={formatDateTime(n.createdAt)}>
                      {formatRelative(n.createdAt, now)}
                    </time>
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start">
                  {n.link?.startsWith("/") && !n.link.startsWith("//") ? (
                    <form action={openNotificationAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <Button type="submit" size="sm" variant="ghost">
                        Abrir
                      </Button>
                    </form>
                  ) : null}
                  {isUnread ? (
                    <form action={markNotificationReadAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <Button type="submit" size="sm" variant="ghost" title="Marcar como lida">
                        <Check /> <span className="sr-only sm:not-sr-only">Lida</span>
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="surface">
          <EmptyState
            icon={<BellOff />}
            title={unreadOnly ? "Nenhuma notificação não lida" : "Nenhuma notificação"}
            description="Avisos de segurança, vagas e eventos novos, envios de candidaturas e lembretes aparecem aqui."
          />
        </div>
      )}
      {items.length === LIMIT ? (
        <p className="mt-3 text-xs text-fg-subtle">Mostrando as {LIMIT} mais recentes.</p>
      ) : null}
    </>
  );
}
