import { addDays, clockLabel, sameDay, zonedParts, zonedTimeToUtc } from "@/lib/timezone";

/**
 * Controle de frequência (seção 8.3 do pedido): limite por dia, por semana, por fonte e por operação,
 * intervalo mínimo, dias e horários permitidos e pausa. Vale para tudo o que o Farol envia; o que a
 * pessoa envia por conta própria entra na conta, mas nunca é bloqueado.
 */

export interface LimitSettings {
  dailyLimit: number;
  weeklyLimit: number;
  sourceDailyLimit: number;
  operationDailyLimit: number;
  minIntervalMinutes: number;
  /** 1 = segunda ... 7 = domingo. */
  weekdays: number[];
  /** Minutos desde a meia-noite, no fuso escolhido. Fim menor que o início = passa da meia-noite. */
  windowStart: number;
  windowEnd: number;
  timeZone: string;
  pausedAt: Date | null;
  pausedReason: string | null;
}

export interface SentRecord {
  sentAt: Date;
  source: string;
  operationIds: readonly string[];
}

export type LimitCode = "paused" | "window" | "weekday" | "daily" | "weekly" | "source" | "operation" | "interval";

export interface LimitCheck {
  ok: boolean;
  /** O que impede agora, em frases prontas. */
  reasons: { code: LimitCode; message: string }[];
  /** Próximo horário em que o envio cabe nos limites (nulo se estiver em pausa ou não houver horário). */
  nextAt: Date | null;
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function inWindow(minutes: number, s: LimitSettings): boolean {
  if (s.windowStart === s.windowEnd) return true;
  return s.windowStart < s.windowEnd ? minutes >= s.windowStart && minutes < s.windowEnd : minutes >= s.windowStart || minutes < s.windowEnd;
}

interface Block {
  code: LimitCode;
  message: string;
  /** Quando este impedimento deixa de valer. */
  until: Date;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Impedimentos no instante dado. */
function blocksAt(at: Date, s: LimitSettings, records: readonly SentRecord[], target: Pick<SentRecord, "source" | "operationIds">): Block[] {
  const blocks: Block[] = [];
  const local = zonedParts(at, s.timeZone);
  const minutes = local.hour * 60 + local.minute;
  const midnight = () => zonedTimeToUtc(addDays(local, 1), 0, s.timeZone);

  if (!s.weekdays.includes(local.weekday)) blocks.push({ code: "weekday", message: "Hoje não é um dos dias permitidos para envio.", until: midnight() });
  else if (!inWindow(minutes, s)) {
    const today = zonedTimeToUtc(local, s.windowStart, s.timeZone);
    blocks.push({
      code: "window",
      message: `Fora do horário permitido (das ${clockLabel(s.windowStart)} às ${clockLabel(s.windowEnd)}).`,
      until: today > at ? today : zonedTimeToUtc(addDays(local, 1), s.windowStart, s.timeZone),
    });
  }

  const past = records.filter((r) => r.sentAt <= at);
  const today = past.filter((r) => sameDay(zonedParts(r.sentAt, s.timeZone), local));
  if (today.length >= s.dailyLimit) blocks.push({ code: "daily", message: `Limite de ${plural(s.dailyLimit, "candidatura", "candidaturas")} por dia atingido.`, until: midnight() });
  if (today.filter((r) => r.source === target.source).length >= s.sourceDailyLimit)
    blocks.push({ code: "source", message: `Limite de ${s.sourceDailyLimit} por dia para esta fonte atingido.`, until: midnight() });
  if (target.operationIds.some((id) => today.filter((r) => r.operationIds.includes(id)).length >= s.operationDailyLimit))
    blocks.push({ code: "operation", message: `Limite de ${s.operationDailyLimit} por dia para a mesma operação de busca atingido.`, until: midnight() });

  const week = past.filter((r) => r.sentAt.getTime() > at.getTime() - WEEK_MS).sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime());
  if (week.length >= s.weeklyLimit) {
    // Libera quando o envio que ocupa a última vaga da semana completar 7 dias.
    const frees = week[week.length - s.weeklyLimit]!;
    blocks.push({ code: "weekly", message: `Limite de ${plural(s.weeklyLimit, "candidatura", "candidaturas")} em 7 dias atingido.`, until: new Date(frees.sentAt.getTime() + WEEK_MS) });
  }

  const last = past.reduce<Date | null>((latest, r) => (!latest || r.sentAt > latest ? r.sentAt : latest), null);
  if (last && s.minIntervalMinutes > 0) {
    const until = new Date(last.getTime() + s.minIntervalMinutes * 60_000);
    if (until > at) blocks.push({ code: "interval", message: `Intervalo mínimo de ${plural(s.minIntervalMinutes, "minuto", "minutos")} entre candidaturas.`, until });
  }
  return blocks;
}

/** Um envio cabe nos limites agora? Se não, por quê e a partir de quando. */
export function checkLimits(s: LimitSettings, records: readonly SentRecord[], target: Pick<SentRecord, "source" | "operationIds">, now = new Date()): LimitCheck {
  if (s.pausedAt) return { ok: false, reasons: [{ code: "paused", message: s.pausedReason ?? "Os envios estão em pausa." }], nextAt: null };
  const blocks = blocksAt(now, s, records, target);
  if (!blocks.length) return { ok: true, reasons: [], nextAt: now };

  let nextAt: Date | null = null;
  if (s.weekdays.length && s.dailyLimit > 0 && s.weeklyLimit > 0 && s.sourceDailyLimit > 0 && s.operationDailyLimit > 0) {
    // Avança de impedimento em impedimento até achar um horário livre (cada passo pula para o fim de um deles).
    let t = now;
    for (let i = 0; i < 60; i++) {
      const pending = blocksAt(t, s, records, target);
      if (!pending.length) {
        nextAt = t;
        break;
      }
      const jump = new Date(Math.max(...pending.map((b) => b.until.getTime())));
      if (jump <= t) break;
      t = jump;
    }
  }
  return { ok: false, reasons: blocks.map(({ code, message }) => ({ code, message })), nextAt };
}

/** Uso do dia e da semana, para mostrar ao lado dos limites. */
export function usage(s: Pick<LimitSettings, "timeZone">, records: readonly SentRecord[], now = new Date()): { today: number; week: number } {
  const local = zonedParts(now, s.timeZone);
  return {
    today: records.filter((r) => r.sentAt <= now && sameDay(zonedParts(r.sentAt, s.timeZone), local)).length,
    week: records.filter((r) => r.sentAt <= now && r.sentAt.getTime() > now.getTime() - WEEK_MS).length,
  };
}
