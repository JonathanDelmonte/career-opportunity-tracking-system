import { z } from "zod";
import type { Channel } from "../channel";
import { FIELD_TYPES, type AnswerOrigin, type AnswerStatus, type FieldType } from "../form/types";
import manifest from "../../../../extension/manifest.json";

/**
 * Conversa entre a extensão do navegador e o Farol (POST /api/v1/extensao/<ação>, com o código de conexão
 * no cabeçalho Authorization). Tudo o que chega é validado aqui; as respostas estão nos tipos abaixo.
 */

/** Versão publicada da extensão: a que o pacote baixado no Farol traz. */
export const EXTENSION_VERSION: string = manifest.version;

/** Prefixo dos códigos: facilita reconhecer um código do Farol vazado em algum lugar. */
export const EXTENSION_TOKEN_PREFIX = "farol_ext_";

/** Arquivos e imagens chegam em base64; a hospedagem gratuita aceita pedidos de até 4,5 MB. */
export const REQUEST_MAX = 4_300_000;
export const ATTACHMENT_MAX = 2_500_000;
export const SCREENSHOT_MAX = 900_000;

const id = z.string().min(1).max(64);
const pageUrl = z.url().max(4_000);
const base64 = (bytes: number) => z.string().max(Math.ceil((bytes * 4) / 3) + 4).regex(/^[A-Za-z0-9+/]*={0,2}$/);

export const fieldSchema = z.object({
  id: z.string().min(1).max(300),
  label: z.string().max(4_000),
  type: z.enum(FIELD_TYPES),
  options: z.array(z.string().max(2_000)).max(600).default([]),
  required: z.boolean().default(false),
  name: z.string().max(400).nullish(),
  autocomplete: z.string().max(200).nullish(),
  section: z.string().max(1_000).nullish(),
});

export const requests = {
  contexto: z.object({ version: z.string().max(20).optional() }),
  /** `application`: a candidatura já ligada à aba, quando o endereço sozinho não diz qual é. */
  pagina: z.object({ url: pageUrl, application: id.nullish() }),
  candidatura: z.object({ url: pageUrl, matchId: id.nullish(), title: z.string().trim().max(200).nullish(), company: z.string().trim().max(160).nullish() }),
  documentos: z.object({ application: id, resume: id.nullable(), letter: id.nullable() }),
  formulario: z.object({ application: id, url: pageUrl, fields: z.array(fieldSchema).min(1).max(200) }),
  ia: z.object({ application: id }),
  resposta: z.object({ application: id, key: z.string().min(1).max(400), values: z.array(z.string().max(8_000)).max(60), remember: z.boolean().default(true) }),
  textos: z.object({ application: id.nullish() }),
  arquivo: z.object({ application: id, kind: z.enum(["resume", "letter"]) }),
  permissao: z.object({ application: id }),
  envio: z.object({
    application: id,
    submission: id.nullish(),
    url: pageUrl,
    /** Página de confirmação reconhecida pela extensão ou a pessoa disse que enviou. */
    evidence: z.enum(["confirmation_page", "person"]),
    /** Milissegundos desde o clique em Enviar: a pessoa pode responder bem depois, e o relógio do computador pode estar errado. */
    ago: z.number().int().min(0).nullish(),
    answers: z.array(z.object({ field: fieldSchema, values: z.array(z.string().max(8_000)).max(60) })).max(200).default([]),
    /** Arquivo que estava no campo do currículo na hora do envio. O conteúdo só vem se não for o do Farol. */
    resume: z.object({ name: z.string().max(200), sha256: z.string().regex(/^[0-9a-f]{64}$/), data: base64(ATTACHMENT_MAX).nullish() }).nullish(),
    letter: z.enum(["file", "text", "none"]).nullish(),
    screenshot: base64(SCREENSHOT_MAX).nullish(),
  }),
  /** `release`: não saiu, e a pessoa pode tentar de novo. */
  erro: z.object({ application: id, submission: id, outcome: z.enum(["release", "failed", "uncertain"]), message: z.string().max(400) }),
  desconectar: z.object({}),
} as const;

export type ExtensionAction = keyof typeof requests;
export type ExtensionRequest<A extends ExtensionAction> = z.output<(typeof requests)[A]>;
export const isExtensionAction = (v: string): v is ExtensionAction => Object.hasOwn(requests, v);

// ───── Respostas ─────

export interface SiteView {
  key: string;
  label: string;
  /** "fill": a extensão preenche; "copy": só mostra os textos, sem tocar na página. */
  mode: "fill" | "copy";
  /** FORM: sem conta; PORTAL: a pessoa entra com a conta dela (nunca é enviado pela extensão). */
  channel: Channel;
  help: string;
}

export interface ApplicationView {
  id: string;
  title: string;
  company: string | null;
  stage: string;
  /** Ainda não saiu: dá para preencher. */
  open: boolean;
  /** Aprovada pela pessoa e na fila da extensão. */
  approved: boolean;
  /** Envio que ninguém sabe se saiu: a extensão pergunta à pessoa antes de preencher de novo. */
  unconfirmed: { submission: string; ago: number } | null;
  resumeId: string | null;
  letterId: string | null;
  /** Página do formulário (ou da vaga, quando o endereço do formulário não é conhecido). */
  url: string;
  sentAt: string | null;
}

export interface DocumentOption {
  id: string;
  title: string;
}

/** O mesmo dado em partes, para o campo que recusa o formato completo ou sugere opções ao digitar. */
export interface FieldHints {
  /** Telefone sem o código do país, só dígitos. */
  national?: string;
  /** Lugar: a cidade e as formas de escrever o estado e o país. */
  city?: string;
  region?: string[];
  country?: string[];
}

export interface FieldView {
  id: string;
  key: string;
  status: AnswerStatus;
  values: string[];
  note: string | null;
  origin: AnswerOrigin | null;
  /** O que é o campo ("phone", "location"...), para escrever do jeito que ele aceita. */
  kind: string | null;
  type: FieldType;
  /** Campo de arquivo que o Farol preenche. */
  file: "resume" | "letter" | null;
  hints: FieldHints | null;
}

export interface QueueItem {
  application: string;
  title: string;
  company: string | null;
  url: string;
  site: string;
  /** Só cabe nos limites a partir daqui. */
  notBefore: string | null;
}
