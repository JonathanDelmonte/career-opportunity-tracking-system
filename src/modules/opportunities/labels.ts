import type { BadgeTone } from "@/components/ui/badge";
import type { EligibilityStatus } from "@/modules/eligibility/minors";

/** Rótulos de situação usados em componentes de cliente (sem dependências pesadas). */

export const ELIGIBILITY_LABELS: Record<EligibilityStatus, string> = {
  ELIGIBLE: "Sem impedimento",
  CONDITIONAL: "Com condições",
  UNKNOWN: "A confirmar",
  INELIGIBLE: "Impedimento",
};

export const ELIGIBILITY_TONES: Record<EligibilityStatus, BadgeTone> = {
  ELIGIBLE: "success",
  CONDITIONAL: "warning",
  UNKNOWN: "neutral",
  INELIGIBLE: "danger",
};

export const ELIGIBILITY_HELP: Record<EligibilityStatus, string> = {
  ELIGIBLE: "Nada nos dados do perfil impede a candidatura.",
  CONDITIONAL: "Pode se candidatar se cumprir as condições indicadas.",
  UNKNOWN: "O anúncio ou o perfil não trazem informação suficiente.",
  INELIGIBLE: "Há um impedimento legal ou declarado no anúncio.",
};

/** Tamanho do texto da vaga que a pessoa pode colar, em caracteres. */
export const AD_TEXT_MIN = 40;
export const AD_TEXT_MAX = 20_000;

export const RUN_STATUS_LABELS = { SUCCESS: "Concluída", PARTIAL: "Parcial", FAILED: "Falhou", RUNNING: "Em andamento" } as const;
export const RUN_STATUS_TONES: Record<keyof typeof RUN_STATUS_LABELS, BadgeTone> = { SUCCESS: "success", PARTIAL: "warning", FAILED: "danger", RUNNING: "accent" };

export const SOURCE_STATUS_LABELS = {
  ok: "Consultada",
  partial: "Consultada em parte",
  up_to_date: "Em dia",
  not_configured: "Sem chave",
  rate_limited: "Limite atingido",
  timed_out: "Tempo esgotado",
  error: "Erro",
  skipped: "Não consultada",
} as const;
export const SOURCE_STATUS_TONES: Record<keyof typeof SOURCE_STATUS_LABELS, BadgeTone> = {
  ok: "success",
  partial: "warning",
  up_to_date: "neutral",
  not_configured: "warning",
  rate_limited: "warning",
  timed_out: "warning",
  error: "danger",
  skipped: "neutral",
};
