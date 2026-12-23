import "server-only";
import { z } from "zod";
import { OAuthError } from "@/modules/oauth/errors";
import { retryAfterMs, type AccountCall } from "@/modules/oauth/tokens";
import type { IncomingMessage } from "./message";

/**
 * Leitura do Outlook pelo Microsoft Graph v1.0 (https://learn.microsoft.com/en-us/graph/api/user-list-messages).
 * Primeiro só o cabeçalho das mensagens novas; o texto, uma a uma, só das que parecem falar de um processo seletivo.
 */

export const PAGE_SIZE = 100;
const Failure = z.object({ error: z.object({ code: z.string().optional() }) });
const Recipient = z.object({ emailAddress: z.object({ name: z.string().nullish(), address: z.string().nullish() }) });
const Header = z.object({
  id: z.string().min(1),
  internetMessageId: z.string().nullish(),
  subject: z.string().nullish(),
  from: Recipient.nullish(),
  replyTo: z.array(Recipient).nullish(),
  receivedDateTime: z.string(),
  parentFolderId: z.string().nullish(),
  isDraft: z.boolean().nullish(),
});
const Page = z.object({ value: z.array(Header) });
const Opened = z.object({
  body: z.object({ content: z.string().nullish() }).nullish(),
  webLink: z.string().nullish(),
  internetMessageHeaders: z.array(z.object({ name: z.string(), value: z.string().nullish() })).nullish(),
});

export interface MailHeader {
  /** Endereço da mensagem na API. */
  ref: string;
  /** Não muda quando a mensagem troca de pasta. */
  id: string;
  from: string;
  replyTo: string | null;
  subject: string;
  receivedAt: Date;
  folder: string | null;
  draft: boolean;
}

const written = (r: z.infer<typeof Recipient> | null | undefined) => (r?.emailAddress.address ? `${r.emailAddress.name ?? ""} <${r.emailAddress.address}>`.trim() : "");

async function problem(res: Response): Promise<never> {
  const code = Failure.safeParse(await res.json().catch(() => null)).data?.error.code ?? "";
  if (/MailboxNotEnabled/i.test(code)) throw new OAuthError("retry", "Esta conta da Microsoft não tem uma caixa do Outlook. Conecte outra conta.");
  if (res.status === 403) throw new OAuthError("expired", "A autorização na Microsoft não inclui a leitura do e-mail. Conecte de novo e aceite a permissão.");
  if (res.status === 429 || res.status >= 500) throw new OAuthError("retry", "O Outlook pediu para esperar. O Farol tenta de novo.", retryAfterMs(res));
  throw new OAuthError("retry", `O Outlook recusou a leitura (${(code || String(res.status)).slice(0, 60)}).`);
}

/** Só o site do Outlook: um link de outro lugar não entra na tela. */
function officialLink(url: string | null | undefined): string | null {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" && /^outlook\.(?:live\.com|office\.com|office365\.com|cloud\.microsoft)$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

export type SkippedFolder = "junkemail" | "deleteditems" | "sentitems" | "drafts";

export function outlookMail(call: AccountCall) {
  return {
    /** Identificação das pastas que não contam (e da de lixo eletrônico, que conta com ressalva). */
    async folder(name: SkippedFolder): Promise<string | null> {
      const res = await call(`/v1.0/me/mailFolders/${name}?$select=id`);
      if (res.status === 404) return null;
      if (!res.ok) await problem(res);
      return z.object({ id: z.string() }).parse(await res.json()).id;
    },
    /** Cabeçalhos a partir de uma data, da mais antiga para a mais nova. */
    async headers(since: Date): Promise<MailHeader[]> {
      const query = new URLSearchParams({
        $filter: `receivedDateTime ge ${since.toISOString().replace(/\.\d+Z$/, "Z")}`,
        $orderby: "receivedDateTime asc",
        $select: "id,internetMessageId,subject,from,replyTo,receivedDateTime,parentFolderId,isDraft",
        $top: String(PAGE_SIZE),
      });
      const res = await call(`/v1.0/me/messages?${query}`);
      if (!res.ok) await problem(res);
      return Page.parse(await res.json()).value.map((m) => ({
        ref: m.id,
        id: m.internetMessageId || m.id,
        from: written(m.from),
        replyTo: written(m.replyTo?.[0]) || null,
        subject: m.subject ?? "",
        receivedAt: new Date(m.receivedDateTime),
        folder: m.parentFolderId ?? null,
        draft: m.isDraft ?? false,
      }));
    },
    /** Abre uma mensagem. Nula quando ela saiu de lá nesse meio-tempo. */
    async open(m: MailHeader, spam: boolean): Promise<IncomingMessage | null> {
      const res = await call(`/v1.0/me/messages/${encodeURIComponent(m.ref)}?$select=body,webLink,internetMessageHeaders`, { headers: { Prefer: 'outlook.body-content-type="text"' } });
      if (res.status === 404) return null;
      if (!res.ok) await problem(res);
      const { body, webLink, internetMessageHeaders } = Opened.parse(await res.json());
      return {
        id: m.id,
        from: m.from,
        replyTo: m.replyTo,
        subject: m.subject,
        receivedAt: m.receivedAt,
        text: body?.content ?? "",
        // O primeiro é o do servidor que recebeu; os de baixo vêm de quem enviou.
        authentication: internetMessageHeaders?.find((h) => h.name.toLowerCase() === "authentication-results")?.value ?? null,
        spam,
        url: officialLink(webLink),
      };
    },
  };
}
