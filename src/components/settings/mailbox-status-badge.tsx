import type { OAuthProvider } from "@/modules/oauth/catalog";
import { SOURCE_LABELS } from "@/modules/replies/catalog";
import type { MailboxStatus } from "@/modules/replies/mailboxes";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const STATUS: Record<MailboxStatus, { tone: BadgeTone; label: Record<OAuthProvider, string> }> = {
  ok: { tone: "success", label: { google: "ligado", microsoft: "ligado" } },
  waiting: { tone: "warning", label: { google: "falta instalar o script", microsoft: "primeira leitura" } },
  silent: { tone: "danger", label: { google: "script parado", microsoft: "parado" } },
  failing: { tone: "warning", label: { google: "tentando de novo", microsoft: "tentando de novo" } },
  expired: { tone: "danger", label: { google: "ligar de novo", microsoft: "conectar de novo" } },
};

/** Situação da leitura das respostas numa caixa de e-mail. */
export function MailboxStatusBadge({ provider, status, named = false }: { provider: OAuthProvider; status: MailboxStatus; /** Diz de qual caixa é, quando o lugar não diz. */ named?: boolean }) {
  const { tone, label } = STATUS[status];
  const text = label[provider];
  return <Badge tone={tone}>{named ? `${SOURCE_LABELS[provider]}: ${text}` : text[0]!.toUpperCase() + text.slice(1)}</Badge>;
}
