import "server-only";
import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { minorWithoutGuardian } from "@/modules/operations/consent";

/**
 * Consentimento para enviar dados do perfil aos provedores de IA (LGPD, art. 7º, I; art. 14 para
 * menores). É por perfil e específico: diz exatamente o que vai e o que nunca vai. Sem ele, ou sem
 * a autorização do responsável num perfil de menor, nenhuma chamada de IA é feita para o perfil.
 */

export const AI_PROCESSING_KIND = "ai_processing";
/** Muda quando o conjunto de dados enviados mudar; aí a pessoa autoriza de novo. */
export const AI_PROCESSING_VERSION = "2026-12.2";

export const AI_DATA_SENT = [
  "título e resumo profissionais",
  "competências, com a situação (comprovada, praticada ou em desenvolvimento) e o nível",
  "experiências: cargo, organização, projeto, cliente, período, descrição, destaques e tecnologias",
  "formação: curso, nível, instituição, situação e período",
  "idiomas e certificados de idioma",
  "projetos, certificações, cursos e prêmios",
  "preferências de trabalho: cargos, modalidades, contratos, disponibilidade e faixa salarial",
  "instruções permanentes do perfil",
  "país de residência e se o perfil é de menor de idade",
  "o texto da vaga analisada ou a pergunta a responder",
  "o texto do currículo que você mandar ler com IA, sem os dados que nunca são enviados",
] as const;

export const AI_DATA_NEVER_SENT = [
  "nome",
  "e-mail, telefone e endereço",
  "data de nascimento e idade exata",
  "cidade e estado",
  "documentos, nacionalidades e autorizações de trabalho",
  "dados do responsável legal",
  "links pessoais (LinkedIn, GitHub, portfólio)",
  "arquivos enviados em Documentos",
] as const;

export const AI_PROCESSING_TERMS =
  "Autorizo o Farol a enviar aos provedores de IA que eu cadastrar, com as minhas próprias chaves, os dados profissionais deste perfil " +
  "necessários para cada tarefa que eu pedir ou ativar (análise de compatibilidade, currículo personalizado, carta de apresentação, leitura de currículo importado, termos de busca e banco de respostas): " +
  `${AI_DATA_SENT.join("; ")}. Nunca são enviados: ${AI_DATA_NEVER_SENT.join("; ")}. ` +
  "Cada provedor trata os dados segundo a própria política, mostrada na tela de provedores. Esses provedores ficam fora do Brasil (em geral, nos Estados Unidos), " +
  "e autorizo também essa transferência internacional (LGPD, art. 33, VIII). Posso revogar quando quiser em Configurações › Privacidade, " +
  "o que interrompe na hora novos envios deste perfil e cancela as tarefas na fila.";

export async function hasAiConsent(userId: string, profileId: string): Promise<boolean> {
  const c = await prisma.consent.findFirst({
    where: { userId, profileId, kind: AI_PROCESSING_KIND, version: AI_PROCESSING_VERSION, revokedAt: null },
    select: { id: true },
  });
  return Boolean(c);
}

export async function grantAiConsent(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  if (await hasAiConsent(userId, profileId)) return;
  await prisma.consent.create({
    data: { userId, profileId, kind: AI_PROCESSING_KIND, version: AI_PROCESSING_VERSION, metadata: { terms: AI_PROCESSING_TERMS } },
  });
  await audit({ action: "consent.ai_processing.grant", userId, profileId, metadata: { version: AI_PROCESSING_VERSION }, ...meta });
}

/** Revoga e cancela o que estava na fila para o perfil. */
export async function revokeAiConsent(userId: string, profileId: string, meta: RequestMeta): Promise<number> {
  const now = new Date();
  const [, canceled] = await prisma.$transaction([
    prisma.consent.updateMany({ where: { userId, profileId, kind: AI_PROCESSING_KIND, revokedAt: null }, data: { revokedAt: now } }),
    prisma.aiTask.updateMany({
      where: { userId, profileId, status: "QUEUED" },
      data: { status: "CANCELED", finishedAt: now, error: "Autorização de uso de IA revogada." },
    }),
  ]);
  await audit({ action: "consent.ai_processing.revoke", userId, profileId, metadata: { canceledTasks: canceled.count }, ...meta });
  return canceled.count;
}

export type AiAccess =
  | { ok: true }
  | { ok: false; reason: "no_consent" | "minor_without_guardian" | "no_provider"; message: string };

/** Pode usar IA neste perfil? (consentimento, responsável e pelo menos um provedor em uso). */
export async function aiAccess(userId: string, profileId: string): Promise<AiAccess> {
  const [consent, minor, credentials] = await Promise.all([
    hasAiConsent(userId, profileId),
    minorWithoutGuardian(profileId),
    prisma.aiCredential.findMany({ where: { userId }, select: { disabledAt: true, lastStatus: true } }),
  ]);
  if (minor)
    return {
      ok: false,
      reason: "minor_without_guardian",
      message: "Perfil de menor de idade: registre a autorização do responsável em Dados pessoais antes de usar a IA.",
    };
  const accepted = credentials.filter((c) => c.lastStatus !== "invalid_key");
  if (!accepted.some((c) => !c.disabledAt))
    return {
      ok: false,
      reason: "no_provider",
      message: accepted.length
        ? "Seus provedores de IA estão pausados. Volte a usar um deles em Configurações › Provedores de IA."
        : credentials.length
          ? "O provedor de IA recusou a sua chave. Troque-a em Configurações › Provedores de IA."
          : "Cadastre um provedor de IA em Configurações › Provedores de IA. Dá para começar de graça com o Groq.",
    };
  if (!consent) return { ok: false, reason: "no_consent", message: "Autorize o uso de IA neste perfil para continuar." };
  return { ok: true };
}
