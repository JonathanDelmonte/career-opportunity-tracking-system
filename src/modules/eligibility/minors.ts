import { EU_MEMBERS, EEA_NON_EU, SWITZERLAND } from "@/lib/countries";
import { inPlace, ofPlace } from "@/lib/place-text";
import { LEGAL, type LegalRef } from "./legal";

/**
 * Motor de elegibilidade por idade e condição escolar.
 *
 * Importante: este módulo avalia apenas restrições LEGAIS ligadas a idade/escolaridade.
 * Ele nunca conclui elegibilidade a partir do texto de uma vaga (ex.: "não exige experiência").
 * A compatibilidade com requisitos da vaga é responsabilidade do motor de compatibilidade (fase 3).
 */

export const OPPORTUNITY_CATEGORIES = [
  "APPRENTICESHIP",
  "INTERNSHIP",
  "EMPLOYMENT",
  "TRAINEE",
  "FREELANCE_PJ",
  "VOLUNTEER",
  "COURSE_WORKSHOP",
  "COMPETITION",
  "YOUTH_PROGRAM",
  "SCHOLARSHIP",
] as const;
export type OpportunityCategory = (typeof OPPORTUNITY_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<OpportunityCategory, string> = {
  APPRENTICESHIP: "Jovem Aprendiz",
  INTERNSHIP: "Estágio",
  EMPLOYMENT: "Emprego (CLT)",
  TRAINEE: "Programa de trainee",
  FREELANCE_PJ: "PJ / MEI / autônomo",
  VOLUNTEER: "Voluntariado",
  COURSE_WORKSHOP: "Cursos, workshops e eventos",
  COMPETITION: "Competições e olimpíadas",
  YOUTH_PROGRAM: "Programas de desenvolvimento juvenil",
  SCHOLARSHIP: "Bolsas de estudo e iniciação científica",
};

export type EligibilityStatus = "ELIGIBLE" | "CONDITIONAL" | "INELIGIBLE" | "UNKNOWN";

export interface EligibilityResult {
  category: OpportunityCategory;
  status: EligibilityStatus;
  summary: string;
  conditions: string[];
  restrictions: string[];
  legalBasis: LegalRef[];
  needsGuardian: boolean;
}

export interface EligibilityInput {
  /** Idade em anos completos; null quando a data de nascimento não foi informada. */
  age: number | null;
  /** País onde a oportunidade acontece (ISO alfa-2). */
  countryCode: string;
  /** true = possui formação em andamento; false = nenhuma; null = não informado. */
  enrolled: boolean | null;
  completedHighSchool?: boolean;
  /** Matrícula em EJA (anos finais do fundamental) ou educação especial — jornada de estágio menor. */
  reducedInternshipHours?: boolean;
  emancipated?: boolean;
}

const MINOR_PROTECTIONS_BR = [
  "Proibido trabalho noturno (22h às 5h), perigoso ou insalubre para menores de 18 anos.",
  "Proibidas as atividades da Lista TIP (Decreto 6.481/2008) e locais prejudiciais à formação e à moralidade.",
  "O horário deve permitir a frequência à escola.",
];

function result(
  category: OpportunityCategory,
  status: EligibilityStatus,
  summary: string,
  extra: Partial<Omit<EligibilityResult, "category" | "status" | "summary">> = {},
): EligibilityResult {
  return {
    category,
    status,
    summary,
    conditions: extra.conditions ?? [],
    restrictions: extra.restrictions ?? [],
    legalBasis: extra.legalBasis ?? [],
    needsGuardian: extra.needsGuardian ?? false,
  };
}

// ───────────────────────────── Brasil ─────────────────────────────

function evaluateBrazil(category: OpportunityCategory, input: EligibilityInput): EligibilityResult {
  const age = input.age!;
  const minor = age < 18;
  const guardian = minor;
  const notEnrolled = input.enrolled === false;

  switch (category) {
    case "APPRENTICESHIP": {
      if (age < 14)
        return result(category, "INELIGIBLE", "A aprendizagem é permitida a partir dos 14 anos.", {
          legalBasis: [LEGAL.CF_7_XXXIII, LEGAL.CLT_APRENDIZ],
        });
      if (age > 24)
        return result(category, "INELIGIBLE", "O contrato de aprendizagem vale para pessoas de 14 a 24 anos (sem limite para pessoas com deficiência).", {
          legalBasis: [LEGAL.CLT_APRENDIZ],
        });
      const conditions = [
        "Inscrição em programa de aprendizagem profissional (formação teórica + prática).",
        "Jornada de até 6 horas diárias (até 8 horas para quem concluiu o ensino fundamental, computadas as horas de aprendizagem teórica).",
      ];
      if (!input.completedHighSchool)
        conditions.unshift("Matrícula e frequência escolar obrigatórias enquanto não concluir o ensino médio.");
      return result(category, "CONDITIONAL", "Elegível pela idade (14 a 24 anos), cumpridos os requisitos do contrato de aprendizagem.", {
        conditions,
        restrictions: minor ? MINOR_PROTECTIONS_BR : [],
        legalBasis: [LEGAL.CLT_APRENDIZ, LEGAL.LEI_APRENDIZAGEM, LEGAL.DECRETO_APRENDIZAGEM, ...(minor ? [LEGAL.CF_7_XXXIII] : [])],
        needsGuardian: guardian,
      });
    }

    case "INTERNSHIP": {
      if (notEnrolled)
        return result(category, "INELIGIBLE", "Estágio exige matrícula e frequência regular em instituição de ensino.", {
          legalBasis: [LEGAL.LEI_ESTAGIO],
        });
      if (age < 16)
        return result(
          category,
          "INELIGIBLE",
          "A Lei do Estágio não fixa idade mínima, mas a Justiça do Trabalho e o MPT aplicam a vedação constitucional: estágio somente a partir dos 16 anos.",
          { legalBasis: [LEGAL.CF_7_XXXIII, LEGAL.TST_ESTAGIO_16, LEGAL.LEI_ESTAGIO] },
        );
      const hours = input.reducedInternshipHours
        ? "Jornada máxima de 4 horas diárias e 20 semanais (educação especial e anos finais do ensino fundamental na EJA)."
        : "Jornada máxima de 6 horas diárias e 30 semanais (ensino médio regular, educação profissional de nível médio e ensino superior).";
      const conditions = [
        "Matrícula e frequência regular atestadas pela instituição de ensino.",
        "Termo de compromisso entre estudante, instituição de ensino e empresa.",
        hours,
        "Atividades compatíveis com o curso e com o horário escolar.",
      ];
      if (input.enrolled === null) conditions.unshift("Cadastre sua formação em andamento para confirmar a matrícula.");
      if (minor) conditions.push("Termo de compromisso assinado também pelo responsável legal.");
      return result(category, "CONDITIONAL", minor ? "Possível a partir dos 16 anos, com as proteções aplicáveis a menores." : "Possível enquanto houver matrícula e frequência regular.", {
        conditions,
        restrictions: minor ? MINOR_PROTECTIONS_BR : [],
        legalBasis: [LEGAL.LEI_ESTAGIO, ...(minor ? [LEGAL.CF_7_XXXIII, LEGAL.ECA] : [])],
        needsGuardian: guardian,
      });
    }

    case "EMPLOYMENT":
    case "TRAINEE": {
      if (age < 16)
        return result(category, "INELIGIBLE", "Trabalho é proibido para menores de 16 anos, salvo como aprendiz a partir dos 14.", {
          legalBasis: [LEGAL.CF_7_XXXIII, LEGAL.CLT_MENOR],
        });
      if (minor)
        return result(category, "CONDITIONAL", "Permitido a partir dos 16 anos, com restrições de jornada e de atividade.", {
          conditions: [
            "Jornada compatível com a frequência escolar.",
            "Horas extras vedadas, salvo exceções legais; jornadas em mais de um emprego são somadas.",
            "Assistência do responsável legal na rescisão do contrato.",
          ],
          restrictions: MINOR_PROTECTIONS_BR,
          legalBasis: [LEGAL.CF_7_XXXIII, LEGAL.CLT_MENOR, LEGAL.ECA, LEGAL.LISTA_TIP],
          needsGuardian: true,
        });
      return result(category, "ELIGIBLE", "Sem restrição legal por idade.");
    }

    case "FREELANCE_PJ": {
      if (minor && !input.emancipated)
        return result(category, "INELIGIBLE", "Abrir MEI/empresa exige 18 anos ou emancipação (possível a partir dos 16).", {
          legalBasis: [LEGAL.CC_CAPACIDADE],
        });
      return result(category, "ELIGIBLE", "Sem restrição legal por idade.");
    }

    case "VOLUNTEER": {
      if (minor)
        return result(category, "CONDITIONAL", "Possível com autorização do responsável, em atividades compatíveis com a idade.", {
          conditions: [
            "Termo de adesão ao serviço voluntário assinado pelo responsável legal.",
            "A atividade não pode substituir trabalho remunerado nem configurar trabalho infantil.",
            "Verifique a idade mínima exigida pela organização.",
          ],
          restrictions: MINOR_PROTECTIONS_BR,
          legalBasis: [LEGAL.LEI_VOLUNTARIADO, LEGAL.ECA, LEGAL.CF_7_XXXIII],
          needsGuardian: true,
        });
      return result(category, "ELIGIBLE", "Sem restrição legal por idade.", {
        conditions: ["O voluntariado exige um termo de adesão assinado (Lei 9.608/1998)."],
        legalBasis: [LEGAL.LEI_VOLUNTARIADO],
      });
    }

    case "COURSE_WORKSHOP":
    case "COMPETITION":
    case "YOUTH_PROGRAM":
    case "SCHOLARSHIP": {
      return result(category, "ELIGIBLE", minor ? "Recomendado para o perfil; confira a idade mínima de cada iniciativa." : "Sem restrição legal por idade.", {
        conditions: minor ? ["Respeite a idade mínima definida pelo organizador.", "Inscrições de menores podem exigir autorização do responsável."] : [],
        needsGuardian: minor,
      });
    }
  }
}

// ───────────────────────────── Europa (base comum) ─────────────────────────────

const EUROPEAN = new Set<string>([...EU_MEMBERS, ...EEA_NON_EU, SWITZERLAND]);

const WORK_CATEGORIES = new Set<OpportunityCategory>(["APPRENTICESHIP", "INTERNSHIP", "EMPLOYMENT", "TRAINEE", "FREELANCE_PJ"]);

function evaluateEurope(category: OpportunityCategory, input: EligibilityInput): EligibilityResult {
  const age = input.age!;
  const ofCountry = ofPlace(input.countryCode);
  if (age >= 18) return result(category, "ELIGIBLE", "Sem restrição legal por idade.");
  if (!WORK_CATEGORIES.has(category) && category !== "VOLUNTEER")
    return result(category, "ELIGIBLE", "Recomendado para o perfil; confira a idade mínima de cada iniciativa.", {
      conditions: ["Respeite a idade mínima definida pelo organizador.", "Pode ser exigida autorização dos responsáveis."],
      needsGuardian: true,
    });
  if (category === "FREELANCE_PJ")
    return result(category, "INELIGIBLE", "Atividade empresarial independente normalmente exige maioridade civil.", {
      conditions: [`Verifique a legislação ${ofCountry}.`],
    });
  if (age < 15)
    return result(
      category,
      "INELIGIBLE",
      "Na UE, a idade mínima de trabalho não pode ser inferior a 15 anos nem à idade de término da escolaridade obrigatória (exceções restritas para trabalhos leves e formação).",
      { legalBasis: [LEGAL.DIRETIVA_94_33] },
    );
  return result(category, "CONDITIONAL", `Possível conforme as regras ${ofCountry} para adolescentes.`, {
    conditions: [
      `Confirme a idade mínima e a jornada permitida pela legislação ${ofCountry} — as regras nacionais variam.`,
      "Escolaridade obrigatória concluída (ou estágio vinculado a programa de ensino).",
      "Autorização dos responsáveis pode ser exigida.",
    ],
    restrictions: [
      "Jornada de adolescentes limitada (referência da diretiva: 8 horas diárias e 40 semanais).",
      "Trabalho noturno proibido, salvo exceções nacionais.",
      "Avaliação de riscos obrigatória; atividades perigosas vedadas.",
    ],
    legalBasis: [LEGAL.DIRETIVA_94_33],
    needsGuardian: true,
  });
}

// ───────────────────────────── API pública ─────────────────────────────

export function evaluateEligibility(category: OpportunityCategory, input: EligibilityInput): EligibilityResult {
  if (input.age === null)
    return result(category, "UNKNOWN", "Informe a data de nascimento do perfil para avaliar a elegibilidade.");

  const country = input.countryCode.toUpperCase();
  if (country === "BR") return evaluateBrazil(category, input);

  // Exigência de matrícula para estágio é regra geral de mercado também fora do Brasil.
  if (category === "INTERNSHIP" && input.enrolled === false && input.age >= 18)
    return result(category, "CONDITIONAL", "Estágios costumam exigir vínculo com instituição de ensino; confira o edital.");

  if (EUROPEAN.has(country)) return evaluateEurope(category, input);

  if (input.age >= 18) return result(category, "ELIGIBLE", "Sem restrição legal por idade.");
  if (!WORK_CATEGORIES.has(category) && category !== "VOLUNTEER")
    return result(category, "ELIGIBLE", "Recomendado para o perfil; confira a idade mínima de cada iniciativa.", { needsGuardian: true });
  return result(
    category,
    "UNKNOWN",
    `As regras de trabalho para menores ${inPlace(country)} ainda não estão cadastradas na plataforma. Verifique a legislação local antes de se candidatar.`,
    { needsGuardian: true },
  );
}

export function evaluateAllCategories(input: EligibilityInput): EligibilityResult[] {
  return OPPORTUNITY_CATEGORIES.map((c) => evaluateEligibility(c, input));
}

/** Categorias priorizadas para perfis de menores (ordem de recomendação). */
export function priorityCategoriesForAge(age: number | null): OpportunityCategory[] {
  if (age === null || age >= 18) return [];
  if (age < 14) return ["COURSE_WORKSHOP", "COMPETITION", "YOUTH_PROGRAM", "SCHOLARSHIP"];
  if (age < 16) return ["APPRENTICESHIP", "COURSE_WORKSHOP", "COMPETITION", "YOUTH_PROGRAM", "SCHOLARSHIP", "VOLUNTEER"];
  return ["APPRENTICESHIP", "INTERNSHIP", "COURSE_WORKSHOP", "COMPETITION", "YOUTH_PROGRAM", "SCHOLARSHIP", "VOLUNTEER", "EMPLOYMENT"];
}
