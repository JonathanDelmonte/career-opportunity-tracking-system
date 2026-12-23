import type { ReactNode } from "react";
import {
  CalendarDays,
  ChartLine,
  CircleAlert,
  DatabaseZap,
  FileCheck2,
  FileText,
  FolderLock,
  KeyRound,
  LogIn,
  Send,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { ACTION_LABELS, ENTITY_LABELS, type AuditAction } from "@/modules/audit/audit";
import { TASK_LABELS } from "@/modules/ai/catalog";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";

export interface ActivityEntry {
  id: string;
  action: string;
  entityType: string | null;
  profileId: string | null;
  createdAt: Date;
  ipAddress?: string | null;
  userAgent?: string | null;
  /** Detalhes do registro (ex.: o tipo da tarefa de IA). */
  metadata?: unknown;
}

/** Ações que merecem atenção (possível acesso indevido). */
const ALERT_ACTIONS = new Set([
  "auth.login.failed",
  "auth.login.locked",
  "auth.2fa.challenge.failed",
  "auth.2fa.disable",
  "auth.2fa.recovery_used",
  "auth.admin_reset",
]);

function iconFor(action: string): ReactNode {
  if (ALERT_ACTIONS.has(action)) return <CircleAlert />;
  if (action === "auth.login" || action === "auth.logout") return <LogIn />;
  if (action.startsWith("auth.")) return <KeyRound />;
  if (action.startsWith("consent.")) return <FileCheck2 />;
  if (action.startsWith("profile.")) return <UserRound />;
  if (action.startsWith("resume.")) return <FileText />;
  if (action.startsWith("document.")) return <FolderLock />;
  if (action.startsWith("account.")) return <DatabaseZap />;
  if (/^(application|extension|email_sender)\./.test(action)) return <Send />;
  if (/^(event|agenda|calendar)\./.test(action)) return <CalendarDays />;
  if (action.startsWith("market.")) return <ChartLine />;
  return <ShieldCheck />;
}

export function describeActivity(e: Pick<ActivityEntry, "action" | "entityType" | "metadata">): string {
  const base = ACTION_LABELS[e.action as AuditAction] ?? e.action;
  if (e.entityType === "aiTask") {
    const type = (e.metadata as { type?: unknown } | null | undefined)?.type;
    const label = typeof type === "string" ? TASK_LABELS[type as keyof typeof TASK_LABELS] : undefined;
    return label ? `${base} · ${label.toLowerCase()}` : base;
  }
  const entity = e.entityType ? ENTITY_LABELS[e.entityType] : undefined;
  // "Operação de busca editada · operação de busca": o rótulo da ação já diz o que foi.
  return entity && !base.toLowerCase().includes(entity.toLowerCase()) ? `${base} · ${entity}` : base;
}

/** Navegador e sistema a partir do User-Agent, só para exibição (sem identificar a pessoa). */
export function deviceLabel(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (ua.startsWith("farol-cli")) return "Linha de comando (administração)";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  return [browser, os].filter(Boolean).join(" · ") || null;
}

export function ActivityList({
  entries,
  profileLabels,
  detailed = false,
  now = new Date(),
}: {
  entries: ActivityEntry[];
  profileLabels?: Map<string, string>;
  /** Mostra também IP e dispositivo (página de atividades). */
  detailed?: boolean;
  now?: Date;
}) {
  return (
    <ol className="flex flex-col">
      {entries.map((e) => {
        const alert = ALERT_ACTIONS.has(e.action);
        const profile = e.profileId ? profileLabels?.get(e.profileId) : undefined;
        const device = detailed ? deviceLabel(e.userAgent) : null;
        return (
          <li key={e.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border [&_svg]:size-3.5",
                alert ? "border-warning/25 bg-warning/10 text-warning" : "border-line bg-ink-800 text-fg-subtle",
              )}
            >
              {iconFor(e.action)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] leading-5 text-fg">{describeActivity(e)}</p>
              <p className="text-xs leading-5 text-fg-subtle">
                <time dateTime={e.createdAt.toISOString()} title={formatDateTime(e.createdAt)}>
                  {formatRelative(e.createdAt, now)}
                </time>
                {profile ? <> · perfil {profile}</> : null}
                {detailed && e.ipAddress ? <> · IP {e.ipAddress}</> : null}
                {device ? <> · {device}</> : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
