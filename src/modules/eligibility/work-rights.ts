import { EU_MEMBERS, EEA_NON_EU, MERCOSUR_RESIDENCE, SWITZERLAND, countryName } from "@/lib/countries";
import { inPlace, ofPlace } from "@/lib/place-text";
import { LEGAL, type LegalRef } from "./legal";

/**
 * Direitos de trabalho derivados de cidadanias e de autorizações declaradas.
 *
 * Cidadania europeia confere direito de circulação e trabalho; não confere domínio do idioma
 * local — a exigência de idioma é avaliada separadamente na compatibilidade de cada vaga.
 */

export type WorkRightStatus = "FULL" | "CONDITIONAL" | "EXPIRED";
export type WorkRightBasis =
  | "CITIZENSHIP"
  | "EU_FREE_MOVEMENT"
  | "EEA_AGREEMENT"
  | "SWISS_AGREEMENT"
  | "MERCOSUR_RESIDENCE"
  | "DECLARED_AUTHORIZATION";

export interface WorkRight {
  countryCode: string;
  status: WorkRightStatus;
  basis: WorkRightBasis;
  viaNationality?: string;
  explanation: string;
  formalities: string[];
  legalBasis: LegalRef[];
  validUntil?: Date | null;
  /** Só quando vem de um visto ou residência informado no perfil. */
  authorization?: { basis: string; restrictions: string | null };
}

export interface NotCovered {
  countryCode: string;
  note: string;
}

export interface WorkRightsSummary {
  rights: WorkRight[];
  notCovered: NotCovered[];
  euCitizen: boolean;
}

export interface NationalityInput {
  countryCode: string;
}

export interface AuthorizationInput {
  countryCode: string;
  basis: string;
  validUntil: Date | null;
  restrictions: string | null;
}

const EU = new Set(EU_MEMBERS);
const RANK: Record<WorkRightStatus, number> = { FULL: 3, CONDITIONAL: 2, EXPIRED: 1 };

const BASIS_LABEL: Record<string, string> = {
  PERMANENT_RESIDENCE: "residência permanente",
  TEMPORARY_RESIDENCE: "residência temporária",
  WORK_VISA: "visto de trabalho",
  STUDENT_VISA: "visto de estudante",
  WORKING_HOLIDAY: "visto de férias-trabalho",
  OTHER: "autorização declarada",
};

export function deriveWorkRights(
  nationalities: NationalityInput[],
  authorizations: AuthorizationInput[] = [],
  today: Date = new Date(),
): WorkRightsSummary {
  const byCountry = new Map<string, WorkRight>();
  const put = (r: WorkRight) => {
    const prev = byCountry.get(r.countryCode);
    if (!prev || RANK[r.status] > RANK[prev.status]) byCountry.set(r.countryCode, r);
  };

  const natCodes = [...new Set(nationalities.map((n) => n.countryCode.toUpperCase()))];
  const euNationality = natCodes.find((c) => EU.has(c));
  const mercosurNationality = natCodes.find((c) => MERCOSUR_RESIDENCE.includes(c));

  for (const code of natCodes) {
    put({
      countryCode: code,
      status: "FULL",
      basis: "CITIZENSHIP",
      viaNationality: code,
      explanation: `Cidadania ${ofPlace(code)}: direito pleno de trabalho.`,
      formalities: [],
      legalBasis: [],
    });
  }

  if (euNationality) {
    const via = countryName(euNationality);
    for (const code of EU_MEMBERS) {
      if (natCodes.includes(code)) continue;
      put({
        countryCode: code,
        status: "FULL",
        basis: "EU_FREE_MOVEMENT",
        viaNationality: euNationality,
        explanation: `Como cidadão da UE (${via}), pode trabalhar sem visto ou autorização de trabalho, com igualdade de tratamento.`,
        formalities: [
          "Para estadias superiores a 3 meses, o país pode exigir registro de residência.",
          "Registro fiscal e de seguridade social local ao ser contratado.",
          "Alguns cargos da administração pública podem ser reservados a nacionais.",
        ],
        legalBasis: [LEGAL.TFUE_45, LEGAL.DIRETIVA_2004_38, LEGAL.REG_492_2011],
      });
    }
    for (const code of EEA_NON_EU) {
      put({
        countryCode: code,
        status: "FULL",
        basis: "EEA_AGREEMENT",
        viaNationality: euNationality,
        explanation: `A livre circulação de trabalhadores da UE também vale ${inPlace(code)}, pelo Acordo EEE.`,
        formalities: ["Registro de residência conforme regras locais."],
        legalBasis: [LEGAL.ACORDO_EEE],
      });
    }
    put({
      countryCode: SWITZERLAND,
      status: "FULL",
      basis: "SWISS_AGREEMENT",
      viaNationality: euNationality,
      explanation: "O acordo de livre circulação UE–Suíça garante acesso ao mercado de trabalho suíço.",
      formalities: ["Autorização de residência (permis L ou B) emitida com base no contrato de trabalho."],
      legalBasis: [LEGAL.ACORDO_SUICA],
    });
  }

  if (mercosurNationality) {
    for (const code of MERCOSUR_RESIDENCE) {
      if (natCodes.includes(code)) continue;
      put({
        countryCode: code,
        status: "CONDITIONAL",
        basis: "MERCOSUR_RESIDENCE",
        viaNationality: mercosurNationality,
        explanation: `Pode solicitar residência temporária (2 anos) com direito a trabalhar ${inPlace(code)}.`,
        formalities: [
          "Requer pedido de residência no país de destino ou em consulado (documentos e antecedentes).",
          "O direito de trabalhar começa após a concessão da residência.",
        ],
        legalBasis: [LEGAL.MERCOSUL_RESIDENCIA],
      });
    }
  }

  for (const a of authorizations) {
    const code = a.countryCode.toUpperCase();
    const expired = a.validUntil !== null && a.validUntil.getTime() < today.getTime();
    const label = BASIS_LABEL[a.basis] ?? "autorização declarada";
    put({
      countryCode: code,
      status: expired ? "EXPIRED" : a.restrictions ? "CONDITIONAL" : "FULL",
      basis: "DECLARED_AUTHORIZATION",
      explanation: expired
        ? `Autorização (${label}) expirada.`
        : `Autorização declarada: ${label}${a.restrictions ? ` — ${a.restrictions}` : ""}.`,
      formalities: [],
      legalBasis: [],
      validUntil: a.validUntil,
      authorization: { basis: a.basis, restrictions: a.restrictions },
    });
  }

  const notCovered: NotCovered[] = [];
  if (euNationality && !byCountry.has("GB")) {
    notCovered.push({
      countryCode: "GB",
      note: "Desde 2021, cidadãos da UE precisam de visto para trabalhar no Reino Unido (salvo quem obteve settled/pre-settled status).",
    });
  }

  const order = (r: WorkRight) => (r.basis === "CITIZENSHIP" ? 0 : r.basis === "DECLARED_AUTHORIZATION" ? 1 : 2);
  const rights = [...byCountry.values()].sort(
    (a, b) => order(a) - order(b) || countryName(a.countryCode).localeCompare(countryName(b.countryCode), "pt-BR"),
  );

  return { rights, notCovered, euCitizen: Boolean(euNationality) };
}

/** Verifica se há direito pleno (ou condicional) de trabalho num país. */
export function workRightIn(summary: WorkRightsSummary, countryCode: string): WorkRight | undefined {
  return summary.rights.find((r) => r.countryCode === countryCode.toUpperCase() && r.status !== "EXPIRED");
}
