import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import type { Prisma } from "@/generated/prisma/client";
import { notify } from "@/modules/notifications/service";
import { OAuthError } from "@/modules/oauth/errors";
import { accountCall, markExpired } from "@/modules/oauth/tokens";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { consumeUsage } from "@/modules/search/usage";
import { REPLIES_PAGE } from "./catalog";
import { applicationClues } from "./clues";
import { hasMailboxConsent } from "./consent";
import { MESSAGES_PER_DAY } from "./mailboxes";
import { worthOpening } from "./match";
import type { IncomingMessage } from "./message";
import { outlookMail, PAGE_SIZE, type MailHeader } from "./outlook";
import { ingestMessages } from "./service";
import { LOOKBACK_DAYS } from "./terms";

/**
 * Leitura do Outlook ligado a cada perfil: continua de onde parou, uma leitura por vez em cada caixa. O que não
 * couber numa rodada sai na seguinte.
 */

const LEASE_MS = 4 * 60_000;
const NEXT_MS = 25 * 60_000;
const DAY = 86_400_000;
/** Uma mensagem pode aparecer com alguns minutos de atraso: cada leitura volta um pouco. */
const OVERLAP_MS = 10 * 60_000;
/** Minutos até tentar de novo, conforme quantas falhas seguidas houve. */
const BACKOFF_MINUTES = [30, 60, 180, 360, 720];
/** Falhas seguidas até avisar a pessoa: cerca de um dia. */
const NOTIFY_AT = 5;
/** A Microsoft aceita quatro pedidos ao mesmo tempo por caixa. */
const PARALLEL = 4;

export interface ReadResult {
  /** busy: outra leitura está em andamento; off: não há o que ler nesta caixa. */
  status: "ok" | "partial" | "failed" | "busy" | "off";
  checked: number;
  recognized: number;
}

const loaded = { include: { grant: true, profile: { select: { userId: true } } } } satisfies Prisma.ReplyMailboxDefaultArgs;
type Loaded = Prisma.ReplyMailboxGetPayload<typeof loaded>;

async function inParallel<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += PARALLEL) out.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(work))));
  return out;
}

async function tell(m: Loaded, title: string, body: string, key: string): Promise<void> {
  await notify({ userId: m.profile.userId, profileId: m.profileId, kind: "connection", title, body: body.slice(0, 600), link: REPLIES_PAGE, dedupeKey: `caixa:${m.id}:${key}` });
}

async function failed(m: Loaded, err: unknown, now: Date): Promise<void> {
  const { id, grant } = m;
  // A pessoa desligou enquanto o Farol lia.
  if (!grant || !(await prisma.replyMailbox.count({ where: { id } }))) return;
  if (err instanceof OAuthError && err.kind !== "retry") {
    await markExpired(grant, err.message);
    if (await prisma.oAuthGrant.count({ where: { id: grant.id, status: "expired" } }))
      await tell(m, "O Outlook precisa ser conectado de novo", `${err.message} Até lá, o Farol não vê as respostas das empresas.`, `vencida:${grant.createdAt.getTime()}`);
    return;
  }
  if (!(err instanceof OAuthError)) logger.error({ err }, "falha ao ler o Outlook");
  const message = err instanceof OAuthError ? err.message : "Não deu para ler o Outlook agora. O Farol tenta de novo.";
  const failures = m.failures + 1;
  const wait = Math.max(BACKOFF_MINUTES[Math.min(failures, BACKOFF_MINUTES.length) - 1]! * 60_000, err instanceof OAuthError ? (err.retryAfter ?? 0) : 0);
  await prisma.replyMailbox.updateMany({ where: { id }, data: { failures, lastError: message, nextReadAt: new Date(now.getTime() + wait) } });
  if (failures === NOTIFY_AT) await tell(m, "O Farol não está conseguindo ler o Outlook", message, `falhas:${now.toISOString().slice(0, 10)}`);
}

async function readNew(m: Loaded, out: ReadResult, opts: { deadline: number; now: Date }): Promise<void> {
  const { now } = opts;
  const { id, profileId, profile } = m;
  const clues = await applicationClues(profileId, now);
  // Sem candidatura à espera de resposta, a caixa nem é consultada.
  if (!clues.length) return;
  const mail = outlookMail(accountCall(m.grant!));
  const [junk, ...others] = await inParallel(["junkemail", "deleteditems", "sentitems", "drafts"] as const, mail.folder);
  const ignored = (h: MailHeader) => h.draft || (h.folder !== null && others.includes(h.folder));
  const cursor = m.cursorAt ?? now;
  let since = new Date(Math.max(cursor.getTime() - OVERLAP_MS, now.getTime() - LOOKBACK_DAYS * DAY));
  const seen = new Set<string>();

  for (;;) {
    const page = await mail.headers(since);
    const fresh = page.filter((h) => !seen.has(h.ref));
    for (const h of fresh) seen.add(h.ref);
    const relevant = fresh.filter((h) => !ignored(h) && worthOpening(h, clues));
    const recognized = relevant.length ? await open(relevant) : 0;
    const last = page.at(-1)?.receivedAt;
    const checked = fresh.filter((h) => h.receivedAt > cursor && !ignored(h)).length;
    out.checked += checked;
    out.recognized += recognized;
    await prisma.replyMailbox.updateMany({ where: { id }, data: { checked: { increment: checked }, recognized: { increment: recognized }, ...(last && last > cursor ? { cursorAt: last } : {}) } });
    if (page.length < PAGE_SIZE || !last) return;
    // Cem mensagens no mesmo segundo: segue adiante em vez de repetir a página para sempre.
    since = fresh.length ? last : new Date(last.getTime() + 1000);
    if (Date.now() > opts.deadline - 15_000) {
      out.status = "partial";
      return;
    }
  }

  async function open(headers: MailHeader[]): Promise<number> {
    const keys = new Map(headers.map((h) => [sha256Hex(`microsoft:${h.id}`), h]));
    for (const k of await prisma.companyReply.findMany({ where: { profileId, messageKey: { in: [...keys.keys()] } }, select: { messageKey: true } })) keys.delete(k.messageKey);
    if (!keys.size) return 0;
    if (!(await consumeUsage({ scope: `reply-mail:${id}`, limit: MESSAGES_PER_DAY, amount: Math.min(keys.size, MESSAGES_PER_DAY), userId: profile.userId, now })))
      throw new OAuthError("retry", `Limite de ${MESSAGES_PER_DAY} mensagens por dia atingido. A leitura continua amanhã.`, 6 * 3_600_000);
    const messages = (await inParallel([...keys.values()], (h) => mail.open(h, junk !== null && h.folder === junk))).filter((x): x is IncomingMessage => x !== null);
    return ingestMessages({ userId: profile.userId, profileId }, "microsoft", messages, { now, clues });
  }
}

/** Lê o que chegou numa caixa desde a última vez. */
export async function readMailbox(id: string, opts: { deadline: number; now?: Date }): Promise<ReadResult> {
  const now = opts.now ?? new Date();
  const out: ReadResult = { status: "ok", checked: 0, recognized: 0 };
  const { count } = await prisma.replyMailbox.updateMany({
    where: { id, grant: { status: "ok" }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil: new Date(now.getTime() + LEASE_MS), nextReadAt: new Date(now.getTime() + NEXT_MS) },
  });
  if (!count) return { ...out, status: (await prisma.replyMailbox.count({ where: { id, leaseUntil: { gte: now } } })) ? "busy" : "off" };
  try {
    const m = await prisma.replyMailbox.findUniqueOrThrow({ where: { id }, ...loaded });
    if (!(await hasMailboxConsent(m.profile.userId, m.profileId, "microsoft")) || (await minorWithoutGuardian(m.profileId))) return { ...out, status: "off" };
    try {
      await readNew(m, out, { deadline: opts.deadline, now });
      await prisma.replyMailbox.updateMany({ where: { id }, data: { lastSeenAt: now, failures: 0, lastError: null, ...(out.status === "partial" ? { nextReadAt: now } : {}) } });
    } catch (err) {
      await failed(m, err, now);
      out.status = "failed";
    }
    return out;
  } finally {
    await prisma.replyMailbox.updateMany({ where: { id }, data: { leaseUntil: null } });
  }
}

export interface RepliesTick {
  read: number;
  recognized: number;
  failed: number;
}

/** Caixas cuja hora chegou. */
export async function readDueMailboxes(opts: { deadline: number }): Promise<RepliesTick> {
  const out: RepliesTick = { read: 0, recognized: 0, failed: 0 };
  const due = await prisma.replyMailbox.findMany({ where: { nextReadAt: { lte: new Date() }, grant: { status: "ok" } }, orderBy: { nextReadAt: "asc" }, select: { id: true }, take: 200 });
  for (const { id } of due) {
    if (Date.now() > opts.deadline - 5_000) break;
    const r = await readMailbox(id, opts);
    out.read++;
    out.recognized += r.recognized;
    if (r.status === "failed") out.failed++;
  }
  return out;
}
