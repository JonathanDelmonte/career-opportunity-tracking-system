import { normalizeText } from "./text";

/**
 * Escolaridade que o anúncio pede. Fica guardada com a vaga do menor ao maior nível aceito:
 * ["MEDIO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"] vai do ensino médio ao superior, em andamento. Com um valor só, não
 * há nível máximo; vazia, o anúncio não disse ou o Farol não reconheceu.
 */

export const SCHOOL_LEVELS = ["FUNDAMENTAL", "MEDIO", "TECNICO", "GRADUACAO", "POS_GRADUACAO", "MESTRADO", "DOUTORADO"] as const;
export type SchoolLevel = (typeof SCHOOL_LEVELS)[number];

export interface SchoolStep {
  level: SchoolLevel;
  /** Concluído; se não, em andamento. */
  done: boolean;
}

const LEVEL_LABELS: Record<SchoolLevel, string> = {
  FUNDAMENTAL: "ensino fundamental",
  MEDIO: "ensino médio",
  TECNICO: "curso técnico",
  GRADUACAO: "ensino superior",
  POS_GRADUACAO: "pós-graduação",
  MESTRADO: "mestrado",
  DOUTORADO: "doutorado",
};

export const schoolRank = (level: SchoolLevel): number => SCHOOL_LEVELS.indexOf(level);
/** Posição na escala: terminar um nível vem depois de cursá-lo e antes de começar o seguinte. */
export const stepRank = ({ level, done }: SchoolStep): number => schoolRank(level) * 2 + Number(done);

/** "ensino superior em andamento", "pós-graduação completa". */
export const stepLabel = ({ level, done }: SchoolStep): string => `${LEVEL_LABELS[level]} ${done ? (level === "POS_GRADUACAO" ? "completa" : "completo") : "em andamento"}`;

const codeOf = ({ level, done }: SchoolStep): string => `${level}:${done ? "COMPLETED" : "IN_PROGRESS"}`;

/** Lê os códigos guardados com a vaga. */
export function schoolingSteps(codes: readonly string[]): SchoolStep[] {
  return codes.flatMap((code) => {
    const [level, status] = code.split(":");
    return (SCHOOL_LEVELS as readonly string[]).includes(level!) ? [{ level: level as SchoolLevel, done: status === "COMPLETED" }] : [];
  });
}

/** "ensino médio completo", "do ensino médio ao ensino superior, em andamento". */
export function schoolingLabel(codes: readonly string[]): string {
  const [from, to] = schoolingSteps(codes);
  if (!from) return "";
  if (!to || stepRank(to) === stepRank(from)) return stepLabel(from);
  const ongoing = !from.done && !to.done;
  const name = (step: SchoolStep) => (ongoing ? LEVEL_LABELS[step.level] : stepLabel(step));
  const feminine = (step: SchoolStep) => step.level === "POS_GRADUACAO";
  return `${feminine(from) ? "da" : "do"} ${name(from)} ${feminine(to) ? "à" : "ao"} ${name(to)}${ongoing ? ", em andamento" : ""}`;
}

/** Do mais específico para o mais geral: "pós-graduação" também tem "graduação". */
const LEVEL_WORDS: [RegExp, SchoolLevel][] = [
  [/\bdoutorado\b/, "DOUTORADO"],
  [/\bmestrado\b/, "MESTRADO"],
  [/\b(pos graduacao|mba|especializacao)\b/, "POS_GRADUACAO"],
  [/\b(superior|graduacao|bacharelado|licenciatura|tecnologo)\b/, "GRADUACAO"],
  [/\btecnico\b/, "TECNICO"],
  [/\bmedio\b/, "MEDIO"],
  [/\bfundamental\b/, "FUNDAMENTAL"],
];

/** "Ensino Superior/Graduação Incompleto" → o ensino superior em andamento. Sem dizer se é completo, não serve. */
function readStep(text: string | null | undefined): SchoolStep | null {
  const t = normalizeText(text);
  // Quem entrou no pós-doutorado já tem o doutorado.
  if (/\bpos doutorado\b/.test(t)) return { level: "DOUTORADO", done: true };
  const level = LEVEL_WORDS.find(([re]) => re.test(t))?.[1];
  if (!level) return null;
  if (/\b(incomplet[oa]|cursando|em andamento)\b/.test(t)) return { level, done: false };
  return /\b(complet[oa]|concluid[oa])\b/.test(t) ? { level, done: true } : null;
}

/** A escolaridade mínima e a máxima como a fonte as escreve em campos próprios. */
export function statedSchooling([from, to]: readonly (string | null | undefined)[]): string[] {
  const min = readStep(from);
  const max = min && readStep(to);
  return min ? [min, ...(max ? [max] : [])].sort((a, b) => stepRank(a) - stepRank(b)).map(codeOf) : [];
}

/** O nível no título de um estágio: "Estágio Técnico em Mecânica", "Estágio em Direito (Ensino Superior)". */
const TITLE_LEVELS: [RegExp, SchoolLevel][] = [
  [/\b(ensino|nivel) medio\b/, "MEDIO"],
  [/\b(ensino|nivel|curso) tecnico\b|\bestagi\w+ tecnico\b|\b(medio|superior)( ou| e)? tecnico\b/, "TECNICO"],
  [/\b(ensino|nivel) superior\b|\bestagi\w+ superior\b|\b(medio|tecnico)( ou| e)? superior\b|(?<!pos )\bgraduacao\b/, "GRADUACAO"],
  [/\bpos graduacao\b/, "POS_GRADUACAO"],
];
/** "Estágio em Pedagogia, Ensino Fundamental" fala dos alunos, e não de quem estagia. */
const TEACHING = /\b(pedagog|licenciatura|profess|docen|alun|escola|monitor|educa)/;

/** Níveis que o título de um estágio no Brasil diz aceitar, sempre em andamento: sem matrícula não há estágio. */
export function internshipSchooling(title: string): string[] {
  const t = normalizeText(title);
  if (TEACHING.test(t)) return [];
  const levels = TITLE_LEVELS.filter(([re]) => re.test(t)).map(([, level]) => level);
  return levels.length ? [levels[0]!, levels.at(-1)!].map((level) => codeOf({ level, done: false })) : [];
}
