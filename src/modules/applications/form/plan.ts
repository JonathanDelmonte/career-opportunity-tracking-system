import { normalizeText } from "@/modules/sources/text";
import { answerFromBank, findInBank, type BankEntry } from "./bank";
import type { FormFacts } from "./facts";
import { resolveField, type ResolveContext } from "./resolve";
import { classifyField, isIdentity, sensitiveFieldTopic, type FieldKind } from "./rules";
import type { AnswerOrigin, AnswerStatus, FieldAnswer, FormField } from "./types";
import { coerceValues } from "./values";

/**
 * Decide a resposta de cada campo de um formulário, nesta ordem:
 *  1. assunto sensível, aceite, documento ou anexo: só a pessoa, na página;
 *  2. o que a pessoa já respondeu ou aprovou nesta candidatura;
 *  3. dados do perfil;
 *  4. banco de respostas;
 *  5. rascunho da IA (marcado para pedir), sempre com conferência;
 *  6. a pessoa responde uma vez, e a resposta vai para o banco.
 */

export interface PreviousAnswer {
  values: string[];
  origin: AnswerOrigin | null;
  status: AnswerStatus;
  note: string | null;
}

export interface PlanContext extends ResolveContext {
  facts: FormFacts;
  bank: readonly BankEntry[];
  previous: ReadonlyMap<string, PreviousAnswer>;
}

export interface PlannedField {
  field: FormField;
  /** Chave da pergunta na candidatura ("…#2" quando o mesmo texto se repete no formulário). */
  key: string;
  kind: FieldKind | null;
  /** Contato e arquivos: preenchidos na hora, sem virar pergunta. */
  identity: boolean;
  answer: FieldAnswer;
  /** Nada no perfil nem no banco: vale pedir um rascunho à IA. */
  needsAi: boolean;
}

/** Tipos de resposta calculados pelo perfil que ficam mais certos que uma resposta antiga do banco. */
const COMPUTED = new Set<FieldKind>(["experienceYears", "age", "adult", "birthDate", "workAuthorization", "sponsorship"]);
/** Campos abertos opcionais ("Informações adicionais"): em branco é a melhor resposta. */
const OPTIONAL_EXTRA = /\b(additional (information|comments?|notes?)|anything else|informac(ao|oes) adiciona(l|is)|algo mais|comentarios?|comments?|observac(ao|oes)|deseja acrescentar|informacion adicional|message to|mensagem)\b/;
const AI_TYPES = new Set(["TEXT", "LONG_TEXT", "NUMBER", "SELECT", "MULTI_SELECT", "YES_NO"]);
const AI_OPTIONS_MAX = 60;
/**
 * Tipos reconhecidos em que a IA pode ajudar quando o perfil não resolve o formato pedido. Contato,
 * documentos, idade, nacionalidade e autorização de trabalho ficam sempre com a pessoa.
 */
const AI_KINDS = new Set<FieldKind>(["salary", "startDate", "relocation", "experienceYears", "languageLevel", "workedHere"]);

/** Vale pedir à IA um rascunho para este campo? */
export function aiCanDraft(field: FormField, kind: FieldKind | null): boolean {
  if (kind !== null && !AI_KINDS.has(kind)) return false;
  if (!AI_TYPES.has(field.type) || sensitiveFieldTopic(field)) return false;
  const choice = field.type === "SELECT" || field.type === "MULTI_SELECT";
  if (field.options.length > AI_OPTIONS_MAX || (choice && !field.options.length)) return false;
  const norm = normalizeText(field.label);
  return norm.length >= 4 && !(!field.required && OPTIONAL_EXTRA.test(norm));
}

const person = (field: FormField): FieldAnswer => ({
  status: "PERSON",
  values: [],
  origin: null,
  note: field.required ? "Nem o perfil nem o banco de respostas têm esta informação." : "Opcional: sem resposta no perfil.",
});

function keep(previous: PreviousAnswer | undefined, field: FormField): FieldAnswer | null {
  if (!previous?.values.length) return null;
  const values = coerceValues(field, previous.values);
  return values ? { status: previous.status, values, origin: previous.origin, note: previous.note } : null;
}

function decide(field: FormField, key: string, kind: FieldKind | null, classKey: string, ctx: PlanContext): { answer: FieldAnswer; needsAi: boolean } {
  const done = (answer: FieldAnswer) => ({ answer, needsAi: false });
  const resolved = resolveField(field, kind, classKey, ctx.facts, ctx);
  if (resolved && (resolved.status === "SENSITIVE" || resolved.status === "PAGE")) return done(resolved);

  const before = ctx.previous.get(key);
  const kept = keep(before, field);
  if (kept && before!.origin === "PERSON") return done(kept);
  if (isIdentity(kind)) return done(resolved ?? person(field));
  // Aprovada antes, com o mesmo valor: continua aprovada. Se o perfil mudou, vale o valor novo.
  if (kept && before!.status === "READY" && before!.origin !== "PROFILE") return done(kept);
  const answered = resolved && resolved.values.length ? resolved : null;
  if (answered && kept?.status === "READY" && kept.values.join("\n") === answered.values.join("\n")) return done(kept);

  const match = findInBank(field.label, ctx.bank, ctx);
  const banked = match ? answerFromBank(field, match, ctx.lang) : null;
  if (banked?.status === "READY" && !(kind && COMPUTED.has(kind) && answered)) return done(banked);
  if (answered) return done(answered);
  if (banked) return done(banked);
  if (kept) return done(kept);
  if (resolved) return done(resolved);

  return { answer: person(field), needsAi: aiCanDraft(field, kind) };
}

export function planFields(fields: readonly FormField[], ctx: PlanContext): PlannedField[] {
  const { company } = ctx;
  const asked = new Set(fields.filter((f) => !sensitiveFieldTopic(f)).flatMap((f) => classifyField(f, { company }).kind ?? []));
  const hasLastName = asked.has("lastName");
  const seen = new Map<string, number>();
  return fields.map((field) => {
    const { kind, key: classKey } = classifyField(field, { hasLastName, company });
    const base = classKey || normalizeText(field.name) || field.id;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const key = n > 1 ? `${base}#${n}` : base;
    const { answer, needsAi } = decide(field, key, kind, classKey, { ...ctx, asked });
    return { field, key, kind, identity: isIdentity(kind), answer, needsAi };
  });
}
