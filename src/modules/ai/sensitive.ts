import { normalizeText } from "./lexicon";

/**
 * Perguntas de formulário sobre dados pessoais sensíveis (LGPD, art. 5º, II) ou que costumam ser
 * usadas para discriminar. O Farol nunca pede à IA para respondê-las nem as preenche sozinho.
 */
const TOPICS: [string, RegExp][] = [
  ["raça, cor ou etnia", /(?<![\p{L}])(raca|racial|cor da pele|cor\/raca|etnia|etnico|etnica|race|ethnicity|ethnic|autodeclar\w*|afrodescendente|indigena|pardo|parda|quilombola)(?![\p{L}])/u],
  ["gênero ou orientação sexual", /(?<![\p{L}])(genero|gender|orientacao sexual|sexual orientation|lgbt\w*|transgenero|transgender|nao binari\w*|non-binary|nonbinary|pronomes?|pronouns?|sexo)(?![\p{L}])/u],
  ["deficiência ou saúde", /(?<![\p{L}])(deficiencia|deficiente|pcd|disability|disabled|neurodivergen\w*|autismo|autista|tdah|adhd|condicao de saude|problemas? de saude|estado de saude|health condition|medical condition|doenca|doencas|laudo|cid|gravida|gravidez|gestante|pregnan\w*)(?![\p{L}])/u],
  ["religião ou crença", /(?<![\p{L}])(religiao|religioso|religiosa|religion|religious|crenca|crencas|igreja)(?![\p{L}])/u],
  ["opinião política ou filiação sindical", /(?<![\p{L}])(politica partidaria|partido politico|filiacao|sindicato|sindical|union membership|political)(?![\p{L}])/u],
  ["vida familiar", /(?<![\p{L}])(estado civil|marital status|casado|casada|tem filhos|possui filhos|quantos filhos|have children|number of children)(?![\p{L}])/u],
  ["antecedentes criminais", /(?<![\p{L}])(antecedentes|criminal|condenacao|condenado)(?![\p{L}])/u],
  ["dados biométricos ou genéticos", /(?<![\p{L}])(biometri\w*|genetic\w*|genetico|genetica)(?![\p{L}])/u],
];

/** O assunto sensível da pergunta, ou null. */
export function sensitiveTopic(question: string): string | null {
  const norm = normalizeText(question);
  return TOPICS.find(([, re]) => re.test(norm))?.[0] ?? null;
}
