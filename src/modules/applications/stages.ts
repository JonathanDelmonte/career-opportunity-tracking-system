import type { BadgeTone } from "@/components/ui/badge";

/**
 * Etapas da candidatura (seção 8.4 do pedido). "Encontrada" e "Analisada" não são guardadas aqui: vêm
 * das vagas do perfil e da análise de compatibilidade, e aparecem no funil da tela de candidaturas.
 */
export const STAGES = [
  "SELECTED",
  "RESUME_READY",
  "AWAITING_APPROVAL",
  "SENT",
  "CONFIRMED",
  "UNDER_REVIEW",
  "INTERVIEW",
  "APPROVED",
  "REJECTED",
  "CLOSED",
  "EXPIRED",
] as const;
export type Stage = (typeof STAGES)[number];

export const isStage = (v: unknown): v is Stage => (STAGES as readonly unknown[]).includes(v);

export const STAGE_LABELS: Record<Stage, string> = {
  SELECTED: "Selecionada",
  RESUME_READY: "Currículo preparado",
  AWAITING_APPROVAL: "Aguardando aprovação",
  SENT: "Enviada",
  CONFIRMED: "Confirmada",
  UNDER_REVIEW: "Em análise",
  INTERVIEW: "Entrevista",
  APPROVED: "Aprovada",
  REJECTED: "Reprovada",
  CLOSED: "Encerrada",
  EXPIRED: "Expirada",
};

export const STAGE_HELP: Record<Stage, string> = {
  SELECTED: "Você decidiu se candidatar; falta preparar os documentos.",
  RESUME_READY: "O currículo desta candidatura está escolhido.",
  AWAITING_APPROVAL: "Está tudo pronto: falta você conferir e aprovar o envio.",
  SENT: "A candidatura saiu.",
  CONFIRMED: "A empresa ou o site confirmou que recebeu.",
  UNDER_REVIEW: "A empresa respondeu que está avaliando.",
  INTERVIEW: "Há entrevista marcada ou em andamento.",
  APPROVED: "Você foi escolhido para a vaga.",
  REJECTED: "A empresa não seguiu com a candidatura.",
  CLOSED: "Você desistiu ou o processo terminou sem resposta.",
  EXPIRED: "O prazo da vaga terminou antes do envio.",
};

export const STAGE_TONES: Record<Stage, BadgeTone> = {
  SELECTED: "neutral",
  RESUME_READY: "neutral",
  AWAITING_APPROVAL: "warning",
  SENT: "blue",
  CONFIRMED: "blue",
  UNDER_REVIEW: "accent",
  INTERVIEW: "accent",
  APPROVED: "success",
  REJECTED: "danger",
  CLOSED: "neutral",
  EXPIRED: "neutral",
};

/** Etapas em que a candidatura ainda não saiu. */
export const PREPARING: readonly Stage[] = ["SELECTED", "RESUME_READY", "AWAITING_APPROVAL"];
/** Etapas em que a candidatura saiu e segue em andamento. */
export const IN_PROGRESS: readonly Stage[] = ["SENT", "CONFIRMED", "UNDER_REVIEW", "INTERVIEW"];
export const FINISHED: readonly Stage[] = ["APPROVED", "REJECTED", "CLOSED", "EXPIRED"];

export const isPreparing = (s: Stage) => PREPARING.includes(s);
export const isInProgress = (s: Stage) => IN_PROGRESS.includes(s);
export const isFinished = (s: Stage) => FINISHED.includes(s);
/** Etapas que só fazem sentido depois do envio. */
export const isAfterSending = (s: Stage) => isInProgress(s) || s === "APPROVED" || s === "REJECTED";

export interface BoardColumn {
  key: "prepare" | "approve" | "sent" | "interview" | "result";
  label: string;
  stages: readonly Stage[];
  /** Etapa ao soltar um cartão na coluna. Nula quando é preciso escolher (resultado). */
  drop: Stage | null;
}

export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { key: "prepare", label: "Preparar", stages: ["SELECTED", "RESUME_READY"], drop: "SELECTED" },
  { key: "approve", label: "Aprovar", stages: ["AWAITING_APPROVAL"], drop: "AWAITING_APPROVAL" },
  { key: "sent", label: "Enviadas", stages: ["SENT", "CONFIRMED", "UNDER_REVIEW"], drop: "SENT" },
  { key: "interview", label: "Entrevista", stages: ["INTERVIEW"], drop: "INTERVIEW" },
  { key: "result", label: "Resultado", stages: ["APPROVED", "REJECTED", "CLOSED", "EXPIRED"], drop: null },
];

export const columnOf = (stage: Stage): BoardColumn => BOARD_COLUMNS.find((c) => c.stages.includes(stage))!;

export interface Milestones {
  sentAt: Date | null;
  respondedAt: Date | null;
  interviewedAt: Date | null;
}

/**
 * Marcos da candidatura depois de mudar de etapa. Voltar uma etapa é uma correção, então os marcos
 * que ela desfaz são apagados; o envio só some se não houver registro de envio.
 */
export function milestonesAfter(prev: Milestones, to: Stage, at: Date, hasSubmission: boolean): Milestones {
  const sentAt = prev.sentAt ?? at;
  switch (to) {
    case "SELECTED":
    case "RESUME_READY":
    case "AWAITING_APPROVAL":
      return { sentAt: hasSubmission ? prev.sentAt : null, respondedAt: null, interviewedAt: null };
    case "SENT":
    case "CONFIRMED":
      return { sentAt, respondedAt: null, interviewedAt: null };
    case "UNDER_REVIEW":
      return { sentAt, respondedAt: prev.respondedAt ?? at, interviewedAt: null };
    case "INTERVIEW":
      return { sentAt, respondedAt: prev.respondedAt ?? at, interviewedAt: prev.interviewedAt ?? at };
    case "APPROVED":
    case "REJECTED":
      return { sentAt, respondedAt: prev.respondedAt ?? at, interviewedAt: prev.interviewedAt };
    case "CLOSED":
    case "EXPIRED":
      return { sentAt: prev.sentAt, respondedAt: prev.respondedAt, interviewedAt: prev.interviewedAt };
  }
}
