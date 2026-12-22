import { z } from "zod";
import type { FieldType } from "@/modules/applications/form/types";
import { yesNoOf } from "@/modules/applications/form/options";
import { coerceValues } from "@/modules/applications/form/values";
import type { ProfileDigest } from "../digest";
import { normalizeText, numbersIn } from "../lexicon";
import { restoreMarkers } from "../privacy";
import { verifySentence, verifyText } from "../verifier";

/**
 * Respostas de formulário sugeridas pela IA. A IA lê e propõe; este arquivo decide o que vale:
 *  - opção escolhida precisa existir e, se afirma algo, citar um item do perfil;
 *  - número precisa estar no perfil;
 *  - texto passa pelo verificador de fidelidade, frase por frase.
 * Nada daqui sai como "pronto": a pessoa sempre confere antes de aprovar.
 */

export const FormAnswersOutput = z.object({
  answers: z.array(
    z.object({
      q: z.string().describe("Código da pergunta: Q1, Q2..."),
      text: z.string().describe("Resposta das perguntas de texto e de número; vazio nas perguntas com opções."),
      options: z.array(z.number().int()).describe("Números das opções escolhidas; lista vazia nas perguntas de texto."),
      evidence: z.array(z.string()).describe("Códigos do perfil que sustentam a resposta (S1, E2...); PREF para as preferências de trabalho; BASE para o país de residência e o tempo de experiência."),
      reason: z.string().describe("Uma frase curta, em português, explicando a resposta para a pessoa conferir."),
      needsUserInput: z.boolean().describe("true quando o perfil não traz o que a pergunta pede."),
    }),
  ),
});
export type FormAnswerDraft = z.output<typeof FormAnswersOutput>["answers"][number];

export interface QuestionForAi {
  key: string;
  question: string;
  fieldType: FieldType;
  options: string[];
  required: boolean;
}

export interface CheckedAnswer {
  /** Nulo: a pessoa responde. */
  values: string[] | null;
  note: string;
}

const NO_BASIS = "A IA não encontrou no perfil uma base para responder.";
const NEGATIVE = /^(nenhum\w*|none|not applicable|n a|nao se aplica|nunca|never|sem |no experience|no knowledge)\b/;

/** Opção que nega ou diz "nenhum": não afirma nada sobre a pessoa. */
export function isNegativeOption(option: string): boolean {
  const norm = normalizeText(option).replace(/[^a-z0-9 ]+/g, " ").trim();
  return yesNoOf(option) === "no" || NEGATIVE.test(norm);
}

const TYPE_LABEL: Partial<Record<FieldType, string>> = {
  TEXT: "texto curto (até 20 palavras)",
  LONG_TEXT: "texto (até 120 palavras)",
  NUMBER: "só um número inteiro",
  SELECT: "escolha uma opção",
  MULTI_SELECT: "escolha uma ou mais opções",
  YES_NO: "escolha uma opção",
};

export function questionsBlock(questions: readonly QuestionForAi[], redact: (s: string) => string): string {
  return questions
    .map((q, i) => {
      const lines = [`[Q${i + 1}] ${TYPE_LABEL[q.fieldType] ?? "texto"}${q.required ? "" : " · opcional"}`, redact(q.question)];
      if (q.options.length) lines.push(`Opções: ${q.options.map((o, n) => `${n + 1}) ${redact(o)}`).join(" | ")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

export function checkFormAnswer(
  question: QuestionForAi,
  draft: FormAnswerDraft | undefined,
  ctx: { digest: ProfileDigest; hasPreferences: boolean; jobText: string | undefined; company: string | null },
): CheckedAnswer {
  if (!draft) return { values: null, note: "A IA não respondeu esta pergunta." };
  const { digest } = ctx;
  const reason = checkedReason(draft.reason, ctx);
  if (draft.needsUserInput) return { values: null, note: reason || "O perfil não traz esta informação." };

  const evidence = [...new Set(draft.evidence.map((e) => e.trim().toUpperCase().replace(/[[\]]/g, "")))].filter((e) => digest.refs.has(e) || e === "BASE" || (e === "PREF" && ctx.hasPreferences));
  const labels = evidence.map((e) => digest.refs.get(e)?.label ?? (e === "PREF" ? "suas preferências" : "dados do perfil"));
  const basis = labels.length ? ` Com base em: ${labels.slice(0, 3).join("; ")}.` : "";

  if (question.options.length) {
    const picked = [...new Set(draft.options)].map((n) => question.options[n - 1]).filter((o): o is string => Boolean(o));
    const values = coerceValues({ type: question.fieldType, options: question.options }, picked);
    if (!values) return { values: null, note: NO_BASIS };
    if (values.every(isNegativeOption)) return { values, note: reason || "O perfil não menciona isso." };
    if (!evidence.length) return { values: null, note: NO_BASIS };
    return { values, note: `${reason}${basis}`.trim() };
  }

  if (question.fieldType === "NUMBER") {
    const n = /^\s*(\d{1,6})\b/.exec(draft.text)?.[1];
    const known = new Set([...numbersIn(digest.fidelity.text), ...digest.fidelity.extraNumbers]);
    if (!n || !evidence.length || !known.has(String(Number(n)))) return { values: null, note: "O número não está no perfil: responda você." };
    return { values: [String(Number(n))], note: `${reason}${basis}`.trim() };
  }

  const verified = verifyText(digest.redact(draft.text), digest.fidelity, { scope: "profile", jobText: ctx.jobText, company: ctx.company });
  const text = restoreMarkers(verified.text, digest.displayName);
  const values = coerceValues({ type: question.fieldType, options: [] }, [text]);
  const cut = verified.removed.length;
  const removed = cut ? ` ${cut} ${cut === 1 ? "frase saiu" : "frases saíram"} por não ter base no perfil.` : "";
  if (!values) return { values: null, note: `${NO_BASIS}${removed}` };
  return { values, note: `Rascunho da IA.${basis}${removed}` };
}

/** Explicação da IA, sem as frases que afirmam o que não está no perfil nem no anúncio. */
function checkedReason(reason: string, ctx: { digest: ProfileDigest; jobText: string | undefined; company: string | null }): string {
  const clean = restoreMarkers(ctx.digest.redact(reason.replace(/\s+/g, " ").trim()).slice(0, 300), ctx.digest.displayName);
  if (!clean) return "";
  const reasons = verifySentence(clean, ctx.digest.fidelity, { scope: "profile", jobText: ctx.jobText, company: ctx.company, commentary: true });
  return reasons.length ? "" : clean;
}
