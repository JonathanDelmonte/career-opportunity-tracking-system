import { formatDayTime } from "@/lib/timezone";
import { noticeInfo } from "./catalog";

/** O texto que cada canal recebe. Só monta: não lê o banco nem envia. */

export interface NoticeItem {
  id: string;
  kind: string | null;
  title: string;
  body: string;
  createdAt: Date;
  /** Nome do perfil, quando a conta tem mais de um; nulo nos avisos da conta. */
  profile: string | null;
}

/** Abre o assunto no perfil certo e marca o aviso como lido. */
export const openPath = (id: string) => `/notificacoes/abrir/${id}`;
const INBOX = "/notificacoes";

const hidden = (n: number) => (n === 1 ? "Há um aviso novo para você." : `Há ${n} avisos novos para você.`);
/** O perfil entra no texto só quando o aviso já não fala dele. */
const bodyOf = (i: NoticeItem) => (i.profile && !i.body.includes(i.profile) && !i.title.includes(i.profile) ? `${i.body} (${i.profile})` : i.body);
const cut = (text: string, max: number) => ([...text].length > max ? `${[...text].slice(0, max - 1).join("")}…` : text);

const HOUR = 3_600_000;
/** Segundos em que o aviso ainda interessa. */
export function lifetime(item: NoticeItem, now: Date): number {
  const hours = noticeInfo(item.kind)?.hours ?? 24;
  return Math.max(0, Math.floor((item.createdAt.getTime() + hours * HOUR - now.getTime()) / 1000));
}

export function pushText(items: NoticeItem[], opts: { discreet: boolean; now: Date }) {
  const [first] = items;
  const single = items.length === 1;
  return {
    title: opts.discreet ? "Farol" : single ? cut(first!.title, 120) : `${items.length} avisos novos no Farol`,
    body: opts.discreet ? hidden(items.length) : single ? cut(bodyOf(first!), 400) : cut(items.map((i) => i.title).join("\n"), 400),
    url: single ? openPath(first!.id) : INBOX,
    tag: single ? first!.id : "varios",
    urgent: items.some((i) => noticeInfo(i.kind)?.urgent),
    ttlSeconds: Math.max(...items.map((i) => lifetime(i, opts.now))),
  };
}

const TELEGRAM_MAX = 3_800;
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function telegramHtml(items: NoticeItem[], opts: { discreet: boolean; appUrl: string }): string {
  const link = `<a href="${escape(opts.appUrl + (items.length === 1 ? openPath(items[0]!.id) : INBOX))}">Abrir no Farol</a>`;
  if (opts.discreet) return `${hidden(items.length)}\n${link}`;
  // Cada parte é cortada antes de virar HTML: cortar depois quebraria uma marca ao meio.
  const share = Math.floor(TELEGRAM_MAX / Math.min(items.length, 10));
  const blocks = items.slice(0, 10).map((i) => `<b>${escape(cut(i.title, 150))}</b>\n${escape(cut(bodyOf(i), Math.max(80, Math.floor(share * 0.6) - 150)))}`);
  if (items.length > 10) blocks.push(`e mais ${items.length - 10} no Farol.`);
  return `${blocks.join("\n\n")}\n\n${link}`;
}

export function emailText(items: NoticeItem[], opts: { digest: boolean; discreet: boolean; appUrl: string; timeZone: string; now: Date }): { subject: string; body: string } {
  const settings = `Você recebe este e-mail porque ligou os avisos do Farol. Para mudar ou desligar: ${opts.appUrl}/configuracoes/notificacoes`;
  const single = items.length === 1;
  const count = single ? "1 aviso novo" : `${items.length} avisos novos`;
  if (opts.discreet) return { subject: `Farol: ${count}`, body: `${hidden(items.length)}\n\n${opts.appUrl}${INBOX}\n\n--\n${settings}` };
  if (single && !opts.digest) return { subject: cut(items[0]!.title, 180), body: `${bodyOf(items[0]!)}\n\nAbrir no Farol: ${opts.appUrl}${openPath(items[0]!.id)}\n\n--\n${settings}` };
  const blocks = items.map((i) => `${i.title}\n${bodyOf(i)}\n${formatDayTime(i.createdAt, opts.now, opts.timeZone)} · ${opts.appUrl}${openPath(i.id)}`);
  return { subject: opts.digest ? `Farol: resumo com ${count}` : `Farol: ${count}`, body: `${blocks.join("\n\n")}\n\n--\n${settings}` };
}
