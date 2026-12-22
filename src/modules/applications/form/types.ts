/**
 * Um campo de formulário de candidatura, vindo da API oficial (Greenhouse) ou lido da página pela
 * extensão do navegador. Só texto: nada do que já estava digitado na página é enviado ao Farol.
 */

export const FIELD_TYPES = ["TEXT", "LONG_TEXT", "NUMBER", "DATE", "SELECT", "MULTI_SELECT", "YES_NO", "CHECKBOX", "FILE"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface FormField {
  /** Identificador que a extensão usa para achar o campo de novo na página. */
  id: string;
  label: string;
  type: FieldType;
  options: string[];
  required: boolean;
  /** Atributos `name`/`id` e `autocomplete` do campo, que ajudam a reconhecer dados de contato. */
  name?: string | null;
  autocomplete?: string | null;
  /** Título do bloco em que o campo está ("Voluntary Self-Identification"). */
  section?: string | null;
}

/**
 * READY: pronta para preencher. REVIEW: preenchida, mas a pessoa confere antes de aprovar.
 * PERSON: falta a resposta da pessoa (no Farol ou na página). PAGE: só na página do formulário (aceites,
 * documentos, anexos): o Farol não recebe a resposta. SENSITIVE: nunca preenchida nem guardada.
 */
export type AnswerStatus = "READY" | "REVIEW" | "PERSON" | "PAGE" | "SENSITIVE";
export type AnswerOrigin = "PROFILE" | "BANK" | "AI" | "PERSON";

export interface FieldAnswer {
  status: AnswerStatus;
  /** Texto (um item) ou opções escolhidas. Vazio quando a pessoa precisa responder. */
  values: string[];
  origin: AnswerOrigin | null;
  /** Explicação curta para a pessoa. */
  note: string | null;
}

export const ANSWER_STATUS_LABELS: Record<AnswerStatus, string> = {
  READY: "Pronta",
  REVIEW: "Conferir",
  PERSON: "Falta você",
  PAGE: "Só na página",
  SENSITIVE: "Não preenchida",
};

export const ANSWER_ORIGIN_LABELS: Record<AnswerOrigin, string> = {
  PROFILE: "do seu perfil",
  BANK: "do banco de respostas",
  AI: "rascunho da IA",
  PERSON: "sua resposta",
};
