import { sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";

/**
 * O que a pesquisa avulsa já perguntou às fontes, para duas abas ou duas pessoas não repetirem a mesma consulta.
 * Fica em SourceFeed só uma impressão da pergunta, sem as palavras e sem quem perguntou.
 */

/** Valor de `source` dessas linhas. As telas e os avisos sobre as fontes não as contam. */
export const ASKED_SOURCE = "search";
const KEEP_MS = 2 * 86_400_000;

const print = (text: string) => sha256Hex(text).slice(0, 24);
/** Uma consulta feita com uma cota (da instalação ou da chave da pessoa). */
export const askedKey = (scope: string, id: string) => `pesquisa:${scope.split(":")[0]}:${print(`${scope}|${id}`)}`;
/** Linha que segura a fonte inteira: a cota do dia acabou, ela pediu para esperar ou recusou a chave. */
export const holdKey = (scope: string) => `pesquisa:${scope.split(":")[0]}:espera:${print(scope)}`;

/** A chave ou o limite mudou: a fonte pode ser consultada de novo. */
export const releaseSource = (scope: string) => prisma.sourceFeed.deleteMany({ where: { key: holdKey(scope) } });

export async function forgetOldQuestions(now: Date): Promise<number> {
  return (await prisma.sourceFeed.deleteMany({ where: { source: ASKED_SOURCE, updatedAt: { lt: new Date(now.getTime() - KEEP_MS) } } })).count;
}
