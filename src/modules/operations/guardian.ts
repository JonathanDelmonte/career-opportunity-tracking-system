import { prisma } from "@/lib/db";
import { calculateAge } from "@/lib/dates";

/**
 * Menor de idade sem a autorização do responsável registrada no perfil? Então não há busca
 * automática nem aviso fora do Farol: o tratamento automatizado dos dados de adolescentes exige o
 * melhor interesse e o conhecimento do responsável (LGPD, art. 14).
 */
export async function minorWithoutGuardian(profileId: string): Promise<boolean> {
  const personal = await prisma.personalInformation.findUnique({ where: { profileId }, select: { birthDate: true, guardianConsentAt: true } });
  if (!personal?.birthDate) return false;
  return calculateAge(personal.birthDate) < 18 && !personal.guardianConsentAt;
}
