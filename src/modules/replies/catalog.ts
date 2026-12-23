import type { BadgeTone } from "@/components/ui/badge";
import { pluralize } from "@/lib/utils";
import { isAfterSending, isFinished, STAGES, type Stage } from "@/modules/applications/stages";

/** Respostas das empresas: tipos, indícios e a etapa que cada uma sugere. Sem acesso ao banco: a tela também usa. */

export const REPLY_KINDS = ["received", "in_review", "test", "info_request", "interview", "offer", "rejection", "other"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
export const isReplyKind = (v: unknown): v is ReplyKind => (REPLY_KINDS as readonly unknown[]).includes(v);

interface ReplyInfo {
  label: string;
  tone: BadgeTone;
  stage: Stage | null;
}

export const REPLY_INFO: Record<ReplyKind, ReplyInfo> = {
  received: { label: "Confirmação de recebimento", tone: "blue", stage: "CONFIRMED" },
  in_review: { label: "Andamento do processo", tone: "accent", stage: "UNDER_REVIEW" },
  test: { label: "Teste ou avaliação", tone: "warning", stage: "UNDER_REVIEW" },
  info_request: { label: "Pedido de informação", tone: "warning", stage: "UNDER_REVIEW" },
  interview: { label: "Convite para entrevista", tone: "accent", stage: "INTERVIEW" },
  offer: { label: "Proposta ou aprovação", tone: "success", stage: "APPROVED" },
  rejection: { label: "Resposta negativa", tone: "neutral", stage: "REJECTED" },
  other: { label: "Mensagem da empresa", tone: "neutral", stage: null },
};

/**
 * Etapa sugerida para a candidatura, ou nula para manter a atual. Nunca sugere voltar; uma candidatura
 * encerrada só reabre com um convite ou uma proposta.
 */
export function suggestedStage(kind: ReplyKind, current: Stage): Stage | null {
  const { stage } = REPLY_INFO[kind];
  if (!stage || stage === current) return null;
  if (isFinished(current)) return kind === "interview" || kind === "offer" ? stage : null;
  return STAGES.indexOf(stage) > STAGES.indexOf(current) ? stage : null;
}

/** Etapas que uma resposta pode dar à candidatura. */
export const REPLY_STAGES = STAGES.filter((s) => (isAfterSending(s) && s !== "SENT") || s === "CLOSED");

/** De onde veio a mensagem. */
export type ReplySource = "google" | "microsoft" | "pasted";
export const SOURCE_LABELS: Record<ReplySource, string> = { google: "Gmail", microsoft: "Outlook", pasted: "Colado por você" };

/** O que liga uma mensagem a uma candidatura, do mais forte para o mais fraco. */
export const EVIDENCE_LABELS = {
  conversation: "responde ao e-mail que você enviou",
  address: "veio do endereço que recebeu a candidatura",
  job_link: "tem o link desta vaga",
  domain: "veio do domínio da empresa",
  name_domain: "o domínio de quem enviou tem o nome da empresa",
  company_sender: "o nome da empresa aparece em quem enviou",
  title_subject: "o assunto cita a vaga",
  company_subject: "o assunto cita a empresa",
  platform: "veio do site em que você se candidatou",
  title_text: "o texto cita a vaga",
  company_text: "o texto cita a empresa",
  ats: "veio de um sistema de recrutamento ou site de vagas",
} as const;
export type Evidence = keyof typeof EVIDENCE_LABELS;

/** Motivos para desconfiar de uma mensagem. */
export const WARNINGS = {
  spam: "O seu e-mail pôs esta mensagem no spam.",
  unverified: "O seu e-mail não conseguiu confirmar que ela veio mesmo desse endereço.",
  personal: "Veio de um endereço comum, como os do Gmail, e não do domínio da empresa.",
} as const;
export type Warning = keyof typeof WARNINGS;

export const replyCountLabel = (n: number) => pluralize(n, "resposta de empresa para conferir", "respostas de empresas para conferir");

/** Tamanho do e-mail que a pessoa pode colar. */
export const PASTED_MAX = 20_000;

export const REPLIES_PAGE = "/configuracoes/integracoes/respostas";
export const REPLIES_ENDPOINT = "/api/v1/respostas";
