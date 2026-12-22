import { formatRelative } from "@/lib/dates";
import { formatDayTime } from "@/lib/timezone";
import type { BadgeTone } from "@/components/ui/badge";
import { platformInfo, platformOf } from "./channel";
import type { ApplicationCard } from "./service";
import { isFinished, isPreparing, type Stage } from "./stages";

/** O que cada cartão de candidatura mostra: a situação em uma frase e o que falta para aprovar. */

export interface CardNote {
  tone: BadgeTone;
  icon: "alert" | "check" | "clock" | "calendar" | "mail" | "queue" | "question";
  text: string;
}

export interface CardContext {
  now: Date;
  timeZone: string;
  /** O Gmail da pessoa está conectado para enviar. */
  emailReady: boolean;
}

type Ready = Pick<ApplicationCard, "resume" | "openQuestions" | "channel" | "jobUrl" | "applyUrl">;

/** O que ainda impede a aprovação, pelo que o cartão já sabe. A aprovação confere tudo de novo no servidor. */
export function cardProblem(c: Ready, emailReady: boolean): string | null {
  if (!c.resume) return "Escolha o currículo";
  if (c.openQuestions) return c.openQuestions === 1 ? "Falta 1 resposta sua" : `Faltam ${c.openQuestions} respostas suas`;
  if (c.channel === "EMAIL") return emailReady ? null : "Conecte o Gmail ou envie por conta própria";
  if (platformOf(c.applyUrl ?? c.jobUrl).fill === "copy") return "Este site só aceita envio feito por você";
  return null;
}

/** Já aprovada: na fila, saindo agora ou esperando a pessoa conferir se saiu. */
const isInFlight = (c: Pick<ApplicationCard, "submission" | "stage">) => isPreparing(c.stage) && ["QUEUED", "SENDING", "UNCERTAIN"].includes(c.submission?.status ?? "");

export function cardNote(c: ApplicationCard, ctx: CardContext): CardNote | null {
  const { now, timeZone } = ctx;
  const s = c.submission;
  if (s?.status === "SENDING") return { tone: "accent", icon: "clock", text: "Enviando agora" };
  if (s?.status === "UNCERTAIN") return { tone: "danger", icon: "alert", text: "Confira se saiu" };
  if (isPreparing(c.stage)) {
    if (s?.status === "QUEUED") {
      if (s.method === "EMAIL") return { tone: "accent", icon: "mail", text: s.notBefore && s.notBefore > now ? `E-mail sai ${formatDayTime(s.notBefore, now, timeZone)}` : "E-mail na fila" };
      return { tone: "accent", icon: "queue", text: "Na fila da extensão" };
    }
    if (s?.status === "FAILED") return { tone: "danger", icon: "alert", text: "O envio falhou" };
    const problem = cardProblem(c, ctx.emailReady);
    if (problem) return { tone: "warning", icon: "question", text: problem };
    return { tone: "success", icon: "check", text: c.toReview ? `Pronta; confira ${c.toReview} ${c.toReview === 1 ? "resposta" : "respostas"}` : "Pronta para aprovar" };
  }
  if (isFinished(c.stage)) return null;
  const r = c.nextReminder;
  if (r && (r.kind !== "FOLLOW_UP" || r.dueAt <= now)) {
    const when = formatDayTime(r.dueAt, now, timeZone);
    if (r.kind === "INTERVIEW") return { tone: r.dueAt < now ? "warning" : "accent", icon: "calendar", text: r.dueAt < now ? `Entrevista foi ${when}` : `Entrevista ${when}` };
    if (r.kind === "TASK") return { tone: r.dueAt < now ? "warning" : "neutral", icon: "calendar", text: `${r.title}: ${when}` };
    return { tone: "warning", icon: "clock", text: "Sem resposta até agora" };
  }
  if (c.stage === "INTERVIEW") return { tone: "neutral", icon: "calendar", text: "Sem data marcada" };
  return c.sentAt ? { tone: "neutral", icon: "check", text: `Enviada ${formatRelative(c.sentAt, now)}` } : null;
}

/** Cartão pronto para a tela, sem nada que mude entre o servidor e o navegador. */
export interface CardView {
  id: string;
  title: string;
  company: string | null;
  locationText: string | null;
  stage: Stage;
  automatic: boolean;
  source: string;
  score: number | null;
  hasResume: boolean;
  resumeTitle: string | null;
  hasLetter: boolean;
  toReview: number;
  /** "Greenhouse", "Gupy", "E-mail"... */
  via: string;
  inFlight: boolean;
  problem: string | null;
  note: CardNote | null;
  sentAt: string | null;
}

export function cardView(c: ApplicationCard, ctx: CardContext, sourceLabel: string): CardView {
  return {
    id: c.id,
    title: c.title,
    company: c.company,
    locationText: c.locationText,
    stage: c.stage,
    automatic: c.origin === "AUTO",
    source: sourceLabel,
    score: c.aiScore,
    hasResume: Boolean(c.resume),
    resumeTitle: c.resume?.title ?? null,
    hasLetter: Boolean(c.coverLetterId),
    toReview: c.toReview,
    via: c.channel === "EMAIL" ? "E-mail" : platformInfo(c.platform).label,
    inFlight: isInFlight(c),
    problem: isPreparing(c.stage) ? cardProblem(c, ctx.emailReady) : null,
    note: cardNote(c, ctx),
    sentAt: c.sentAt ? formatDayTime(c.sentAt, ctx.now, ctx.timeZone) : null,
  };
}
