import type { Metadata } from "next";
import { LogOut, MonitorSmartphone } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { describeUserAgent } from "@/lib/user-agent";
import { requireSession } from "@/modules/auth/dal";
import { revokeOtherSessionsAction, revokeSessionAction } from "@/modules/auth/actions";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Panel } from "@/components/ui/layout";
import { ConfirmSubmit } from "@/components/ui/form-controls";
import { ChangePasswordForm, DisableTwoFactorForm, TwoFactorSetup } from "@/components/settings/security-forms";

export const metadata: Metadata = { title: "Segurança" };

const EVENT_LABELS: Record<string, string> = {
  "auth.login": "Login",
  "auth.login.failed": "Tentativa de login recusada",
  "auth.login.locked": "Conta bloqueada temporariamente",
  "auth.logout": "Saída",
  "auth.2fa.challenge.failed": "Código de verificação incorreto",
  "auth.2fa.enable": "Verificação em duas etapas ativada",
  "auth.2fa.disable": "Verificação em duas etapas desativada",
  "auth.2fa.recovery_used": "Código de recuperação usado",
  "auth.password.change": "Senha alterada",
  "auth.session.revoke": "Sessão encerrada",
  "auth.session.revoke_others": "Outras sessões encerradas",
  "auth.register": "Conta criada",
};

export default async function SecurityPage() {
  const session = await requireSession();
  const userId = session.user.id;
  const [user, sessions, events] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpEnabledAt: true, totpRecoveryCodes: true, lastLoginAt: true } }),
    prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() }, twoFactorPending: false },
      orderBy: { lastSeenAt: "desc" },
    }),
    prisma.auditLog.findMany({
      where: { userId, action: { startsWith: "auth." } },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, action: true, createdAt: true, ipAddress: true, userAgent: true },
    }),
  ]);
  const others = sessions.filter((s) => s.id !== session.id).length;

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Segurança"
        description="Senha, verificação em duas etapas e sessões abertas. Senhas são guardadas com Argon2id; o segredo do autenticador é criptografado."
      />
      <div className="flex flex-col gap-6">
        <Panel title="Senha">
          <ChangePasswordForm />
        </Panel>

        <Panel
          title="Verificação em duas etapas"
          actions={user.totpEnabledAt ? <Badge tone="success">Ativa</Badge> : <Badge tone="warning">Desativada</Badge>}
        >
          {user.totpEnabledAt ? (
            <div className="flex flex-col gap-4">
              <p className="text-[13px] text-fg-muted">
                Ativa desde {formatDateTime(user.totpEnabledAt)}. Códigos de recuperação restantes:{" "}
                <span className="num text-fg">{user.totpRecoveryCodes.length}</span>.
              </p>
              <DisableTwoFactorForm />
            </div>
          ) : (
            <TwoFactorSetup />
          )}
        </Panel>

        <Panel
          title="Sessões ativas"
          description="Dispositivos com acesso à conta. Encerre qualquer sessão que você não reconheça."
          actions={
            others > 0 ? (
              <form action={revokeOtherSessionsAction}>
                <ConfirmSubmit icon={<LogOut aria-hidden />} confirmLabel={`Encerrar ${others}?`}>
                  Encerrar as outras
                </ConfirmSubmit>
              </form>
            ) : null
          }
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-line">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-5 py-3.5">
                <MonitorSmartphone className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-fg">
                    {describeUserAgent(s.userAgent)}
                    {s.id === session.id ? (
                      <Badge tone="accent" className="ml-2">
                        Esta sessão
                      </Badge>
                    ) : null}
                  </p>
                  <p className="text-xs text-fg-subtle">
                    {s.ipAddress ? `IP ${s.ipAddress} · ` : ""}aberta {formatRelative(s.createdAt)} · último uso {formatRelative(s.lastSeenAt)} · expira{" "}
                    {formatDateTime(s.expiresAt)}
                  </p>
                </div>
                <form action={revokeSessionAction}>
                  <input type="hidden" name="sessionId" value={s.id} />
                  <ConfirmSubmit icon={<LogOut aria-hidden />} confirmLabel="Encerrar?">
                    <span className="sr-only sm:not-sr-only">Encerrar</span>
                  </ConfirmSubmit>
                </form>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Eventos recentes de segurança" bodyClassName="p-0">
          {events.length ? (
            <ul className="divide-y divide-line">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-[13px]">
                  <span className={e.action.includes("failed") || e.action.includes("locked") ? "text-warning" : "text-fg"}>
                    {EVENT_LABELS[e.action] ?? e.action}
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {formatDateTime(e.createdAt)}
                    {e.ipAddress ? ` · IP ${e.ipAddress}` : ""} · {describeUserAgent(e.userAgent)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-[13px] text-fg-subtle">Nenhum evento registrado.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
