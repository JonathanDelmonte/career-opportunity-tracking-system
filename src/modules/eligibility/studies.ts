import { SCHOOL_LEVELS, schoolingLabel, schoolingSteps, schoolRank, stepLabel, stepRank, type SchoolLevel } from "@/modules/sources/schooling";
import { LEGAL } from "./legal";
import type { OpportunityCategory } from "./minors";
import type { EligibilityCheck } from "./posting";

/** Formação do perfil no formato que a elegibilidade usa, e a comparação com a escolaridade que a vaga pede. */

export interface Studies {
  /** Níveis em andamento, do menor ao maior. */
  current: SchoolLevel[];
  /** Maior nível concluído. */
  done: SchoolLevel | null;
}

const LEVELS = new Map<string, SchoolLevel>([...SCHOOL_LEVELS.map((level) => [level, level] as const), ["TECNOLOGO", "GRADUACAO"]]);
/** O que cada nível exige de quem começa: quem entrou no ensino superior terminou o médio, mesmo sem tê-lo cadastrado. */
const BEFORE: Partial<Record<SchoolLevel, SchoolLevel>> = { MEDIO: "FUNDAMENTAL", TECNICO: "FUNDAMENTAL", GRADUACAO: "MEDIO", POS_GRADUACAO: "GRADUACAO", MESTRADO: "GRADUACAO", DOUTORADO: "GRADUACAO" };

const byRank = (a: SchoolLevel, b: SchoolLevel) => schoolRank(a) - schoolRank(b);

/** Nulo sem nenhuma formação regular cadastrada: cursos livres não contam. */
export function studiesOf(educations: readonly { level: string; status: string }[]): Studies | null {
  const formal = educations.flatMap(({ level, status }) => ((known) => (known ? [{ level: known, status }] : []))(LEVELS.get(level)));
  if (!formal.length) return null;
  const done = formal.flatMap(({ level, status }) => (status === "COMPLETED" ? level : status === "PLANNED" ? [] : (BEFORE[level] ?? [])));
  return {
    current: [...new Set(formal.filter((e) => e.status === "IN_PROGRESS").map((e) => e.level))].sort(byRank),
    done: done.sort(byRank).at(-1) ?? null,
  };
}

/** Matrícula em curso regular; nulo quando o perfil não informa a formação. */
export const isEnrolled = (studies: Studies | null): boolean | null => studies && studies.current.length > 0;
export const finishedHighSchool = (studies: Studies | null): boolean => Boolean(studies?.done && schoolRank(studies.done) >= schoolRank("MEDIO"));

/** "ensino médio e curso técnico em andamento", "ensino superior completo". */
function studiesLabel({ current, done }: Studies): string {
  // O nível concluído só aparece quando diz mais do que o curso atual.
  const steps = [...current.map((level) => ({ level, done: false })), ...(done && (!current.length || schoolRank(done) >= schoolRank(current.at(-1)!)) ? [{ level: done, done: true }] : [])];
  return steps.length ? steps.map(stepLabel).join(" e ") : "nenhum curso concluído ou em andamento";
}

/** A formação do perfil atende à escolaridade que a vaga pede? Nulo quando a vaga não pede nada. */
export function schoolingCheck(codes: readonly string[], category: OpportunityCategory, studies: Studies | null, inBrazil = true): EligibilityCheck | null {
  const [min, max] = schoolingSteps(codes);
  if (!min) return null;
  const asked = `${/^d[oa] /.test(schoolingLabel(codes)) ? "escolaridade " : ""}${schoolingLabel(codes)}`;
  if (!studies)
    return { kind: "profile", status: "UNKNOWN", title: "Formação não informada", detail: `A vaga pede ${asked}. Cadastre a sua formação no perfil para o Farol conferir.`, legalBasis: [] };

  const have = studiesLabel(studies);
  const fits: EligibilityCheck = { kind: "education", status: "ELIGIBLE", title: "Escolaridade compatível", detail: `A vaga pede ${asked}, e o perfil tem ${have}.`, legalBasis: [] };
  const finished = studies.done !== null && schoolRank(studies.done) >= schoolRank(min.level);

  if (category === "INTERNSHIP") {
    // O estágio é parte de um curso: vale o que a pessoa faz agora, e não o que já terminou.
    // Quem faz o técnico sem ter terminado o médio cursa os dois, no integrado ou ao mesmo tempo.
    const current: SchoolLevel[] = studies.current.includes("TECNICO") && !finishedHighSchool(studies) ? ["MEDIO", ...studies.current] : studies.current;
    const accepted = current.some((level) => {
      const enough = min.done ? finished || schoolRank(level) > schoolRank(min.level) : schoolRank(level) >= schoolRank(min.level);
      return enough && (!max || schoolRank(level) <= schoolRank(max.level));
    });
    if (accepted) return fits;
    // A lei brasileira só vale aqui: fora, há estágio para quem acabou de se formar.
    if (!inBrazil)
      return finished
        ? { ...fits, status: "CONDITIONAL", title: `Pede ${asked}`, detail: `O perfil tem ${have}. Confirme se a vaga aceita quem já terminou o curso.` }
        : { ...fits, status: "INELIGIBLE", title: `Pede ${asked}`, detail: `O perfil tem ${have}.` };
    return { ...fits, status: "INELIGIBLE", title: `Pede ${asked}`, detail: `O perfil tem ${have}. O estágio faz parte de um curso, que precisa ser do nível que a vaga aceita.`, legalBasis: [LEGAL.LEI_ESTAGIO] };
  }

  const studying = studies.current.some((level) => schoolRank(level) >= schoolRank(min.level));
  if (!finished && !studying) return { ...fits, status: "INELIGIBLE", title: `Pede ${asked}`, detail: `O perfil tem ${have}.` };
  if (!finished && min.done) return { ...fits, status: "CONDITIONAL", title: `Pede ${asked}`, detail: `O perfil tem ${have}. Confirme se a vaga aceita quem ainda não terminou.` };
  // Num emprego, ter estudado mais não impede; a vaga de aprendiz é para quem está naquela etapa.
  const reached = Math.max(...studies.current.map((level) => stepRank({ level, done: false })), studies.done ? stepRank({ level: studies.done, done: true }) : 0);
  if (category === "APPRENTICESHIP" && max && reached > stepRank(max))
    return { ...fits, status: "CONDITIONAL", title: `Pede ${asked}`, detail: `O perfil tem ${have}, mais do que o anúncio pede. Confirme se a vaga aceita.` };
  return fits;
}
