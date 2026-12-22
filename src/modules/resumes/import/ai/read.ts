import "server-only";
import { modelLabel } from "@/modules/ai/catalog";
import { aiAccess } from "@/modules/ai/consent";
import { AiFailedError, AiRetryLaterError, runStructured } from "@/modules/ai/gateway";
import type { ProfileAggregate } from "@/modules/profiles/aggregate";
import { toLines } from "../lines";
import type { ParsedResume } from "../parse";
import { maskResume } from "./mask";
import { hasItems, resumeFromReading } from "./reading";
import { READING_RULES, ResumeReading, readingPrompt } from "./request";

/** Quem espera está olhando para a tela: passado isto, vale a leitura simples. */
const TIME_LIMIT_MS = 170_000;
const OUTPUT_MAX = 12_000;

export type AiReadResult = { ok: true; parsed: ParsedResume; model: string } | { ok: false; problem: string; canRetry: boolean };

/**
 * Lê o currículo com a IA da pessoa, se o perfil autorizou. O texto sai sem identificação e o que
 * volta é conferido contra o arquivo. Se não der certo, a leitura feita dentro do Farol (`local`)
 * continua valendo.
 */
export async function readResumeWithAi(input: { userId: string; profile: ProfileAggregate; text: string; local: ParsedResume }): Promise<AiReadResult> {
  const { profile, local } = input;
  const access = await aiAccess(input.userId, profile.id);
  if (!access.ok) return { ok: false, problem: access.message, canRetry: false };
  const per = profile.personal;
  // As mesmas linhas da leitura simples: os números apontados pela IA valem para as duas.
  const lines = toLines(input.text.slice(0, 60_000)).slice(0, 2_000);
  const masked = maskResume(lines, {
    names: [local.personal.fullName, per?.fullName, per?.preferredName, per?.guardianName],
    cities: [local.personal.city, per?.city],
    addresses: [per?.address],
    phones: [local.personal.phone, per?.phone, per?.guardianContact],
    birthDate: per?.birthDate,
  });
  try {
    const res = await runStructured({
      userId: input.userId,
      profileId: profile.id,
      taskId: null,
      kind: "resumes",
      system: READING_RULES,
      prompt: readingPrompt(lines, masked.rows, new Date()),
      schemaName: "leitura_de_curriculo",
      schema: ResumeReading,
      maxOutputTokens: OUTPUT_MAX,
      deadline: Date.now() + TIME_LIMIT_MS,
    });
    const parsed = resumeFromReading({ reading: res.data, lines, masked, local });
    if (!hasItems(parsed)) return { ok: false, problem: "A IA não encontrou informações neste arquivo.", canRetry: false };
    return { ok: true, parsed, model: modelLabel(res.provider, res.model) };
  } catch (err) {
    if (err instanceof AiRetryLaterError) return { ok: false, problem: err.message, canRetry: true };
    if (err instanceof AiFailedError) return { ok: false, problem: err.message, canRetry: false };
    throw err;
  }
}
