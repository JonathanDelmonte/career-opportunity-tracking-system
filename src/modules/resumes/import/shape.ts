/**
 * O que um trecho de currículo parece ser (cargo, empresa, cidade, item de lista…), só pelo jeito de
 * estar escrito. São pistas, não certezas: o que sair errado a pessoa corrige na conferência.
 */
import { BRAZIL_STATES, findBrazilState } from "@/lib/brazil";
import { COUNTRY_NAMES } from "@/lib/locale-names";
import { findCity } from "@/modules/events/places";
import { fold } from "./dates";

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
}

export const isUpper = (text: string): boolean => /\p{Lu}/u.test(text) && text === text.toUpperCase();

export const upperFirst = (text: string) => text.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

// ───────────────────────── Lugares e modalidade ─────────────────────────

const STATE_CODES = new Set<string>(BRAZIL_STATES.map((s) => s.code));
const REGIONS = new Set([...Object.values(COUNTRY_NAMES).flatMap((rows) => rows.map(([, name]) => fold(name))), ...BRAZIL_STATES.map((s) => fold(s.name))]);

const MODE = "(?:100%\\s*)?(?:remot[oa]|remote|h[íi]brid[oa]|hybrid|ibrido|hybride|presencial|on-?site|home office|teletrabalho)";
const ONLY_MODE = new RegExp(`^\\(?${MODE}\\)?$`, "i");
const LAST_MODE = new RegExp(`\\s*(?:[,·|–—-]\\s*|\\()${MODE}\\)?$`, "i");

/** "Belo Horizonte, MG", "Belo Horizonte/MG", "Belo Horizonte, MG, Brasil". */
export function locationOf(piece: string): { city: string; state: string } | null {
  const m = piece.trim().match(/^([\p{L}][\p{L} .'’-]{1,60}?)\s*(?:,|-|–|\/)\s*([A-Z]{2})(?:\s*(?:,|-|–)\s*[\p{L} ]{2,40})?$/u);
  if (m && STATE_CODES.has(m[2]!)) return { city: m[1]!.trim(), state: m[2]! };
  return null;
}

/** "Zona Leste", "Jardim América": antes da cidade e do estado, um bairro ou uma região. */
const DISTRICT = /^(?:zona|regiao|bairro|centro|distrito|vila|jardim)\b/;

/** O lugar escrito no trecho, sem a modalidade: "Contagem, Minas Gerais, Brasil (remoto)" → "Contagem, Minas Gerais, Brasil". */
export function placeOf(text: string): string | null {
  const t = text.trim().replace(/\.$/, "").replace(LAST_MODE, "");
  if (!t || /\s[·|]\s/.test(t) || isOrganization(t)) return null;
  if (locationOf(t)) return t;
  const parts = t.split(/\s*[,/]\s*|\s+[–—-]\s+/);
  const named = parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^\p{Lu}/u.test(p) && wordCount(p) <= 5);
  const last = parts[parts.length - 1]!;
  return named && (REGIONS.has(fold(last)) || (STATE_CODES.has(last) && DISTRICT.test(fold(t)))) ? t : null;
}

/** Cidade e estado de "Contagem/MG", "Contagem, Minas Gerais, Brasil", "Zona Leste, São Paulo - SP" ou "London, United Kingdom". */
export function cityOf(text: string): { city: string; state: string } | null {
  const brazil = locationOf(text);
  if (brazil) return brazil;
  const parts = placeOf(text)?.split(/\s*[,/]\s*|\s+[–—-]\s+/);
  if (!parts) return null;
  const at = parts.findLastIndex((p, i) => i > 0 && findBrazilState(p) !== undefined);
  return at > 0 ? { city: parts[at - 1]!, state: findBrazilState(parts[at]!)!.code } : { city: parts[0]!, state: "" };
}

/** "Rua das Flores, 120": endereço, e não título profissional. */
export const isAddress = (text: string): boolean =>
  /^(?:endereco\s*:|(?:rua|avenida|alameda|travessa|rodovia|estrada|praca|quadra|calle|via)\s|(?:r|av|al|rod|trav)\.\s)/.test(fold(text).trim());

/** A cidade no meio de um endereço: "Rua A, 10, Centro, Contagem - MG, 32000-000". */
export function cityInAddress(text: string): { city: string; state: string } | null {
  const found = [...text.matchAll(/(?:^|[,–—|·-]\s*)(\p{Lu}[\p{L} .'’]{1,40}?)\s*[-–—/,(]\s*([A-Z]{2})\b/gu)].filter((m) => STATE_CODES.has(m[2]!));
  const last = found.at(-1);
  return last ? { city: last[1]!.trim(), state: last[2]! } : null;
}

/** O nome de uma cidade, sozinho: "Contagem". Pode ser também o de uma empresa: só vale onde se espera um lugar. */
export const isCityName = (text: string): boolean => findCity(text.trim().replace(LAST_MODE, "")) !== null;

/** Só diz onde ou como se trabalha: cidade, "Remoto", "Belo Horizonte, MG (híbrido)". */
export const isPlace = (text: string): boolean => ONLY_MODE.test(text.trim()) || placeOf(text) !== null;

// ───────────────────────── Cargos, empresas e itens ─────────────────────────

const ORGANIZATION =
  /^(?:[ao]s? |the )?(?:empresa|lojas?(?! (?:virtua(?:l|is)|on-?line)\b)|mercado|supermercados?|mercearia|padaria|confeitaria|farmacia|drogaria|restaurante|lanchonete|pizzaria|hotel|pousada|academia|salao|clinica|hospital|laboratorio|escola|colegio|creche|universidade|faculdade|centro|instituto|fundacao|associacao|ong|igreja|paroquia|sindicato|cooperativa|prefeitura|camara|secretaria (?:de|da|do|municipal|estadual)|ministerio|tribunal|governo|banco(?! de (?:dados|talentos|horas|imagens))|cruz vermelha|caixa economica|agencia|estudio|escritorio|consultorio|construtora|transportadora|transportes|industria|fabrica|grupo|startup|projeto|museu|biblioteca|atelie|senai|senac|sesi|sesc|sebrae|etec|fatec|cefet|university|college|school|institute|bank|company)\b|\b(?:ltda|eireli|s\.a|s\/a|inc|ltd|llc|gmbh|corp|srl)\.?$/;

const ROLE =
  /\b(?:estagiari[oa]|estagio|trainee|aprendiz\w*|bolsista|assistente|auxiliar|ajudante|analista|especialista|atendente|operador\w*|recepcionista|vendedor\w*|balconista|repositor\w*|estoquista|entregador\w*|motorista|garcom|garconete|cozinheir[oa]|cuidador\w*|professor\w*|instrutor\w*|educador\w*|tradutor\w*|redator\w*|jornalista|fotograf[oa]|designer|desenvolvedor\w*|programador\w*|engenheir[oa]|arquitet[oa]|consultor\w*|coordenador\w*|supervisor\w*|gerente|diretor\w*|gestor\w*|encarregad[oa]|fundador\w*|voluntari[oa]|pesquisador\w*|cientista|social media|videomaker|copywriter|cabeleireir[oa]|manicure|maquiador\w*|costureir[oa]|diarista|faxineir[oa]|camareir[oa]|copeir[oa]|zelador\w*|porteir[oa]|vigilante|jardineir[oa]|pedreir[oa]|eletricista|encanador|marceneir[oa]|mecanico|soldador\w*|montador\w*|frentista|almoxarife|conferente|corretor\w*|farmaceutic[oa]|veterinari[oa]|bibliotecari[oa]|pedagog[oa]|enfermeir[oa]|medic[oa]|fisioterapeuta|psicolog[oa]|nutricionista|dentista|advogad[oa]|contador\w*|economista|comprador\w*|representante|freelancer|developer|engineer|manager|assistant|intern|analyst|specialist|teacher|clerk|cashier|waiter|waitress|driver|nurse|coordinator|director|founder|volunteer|researcher|consultant|technician|operator|desarrollador\w*|ingenier[oa]|sviluppator\w*|developpeu\w*|entwickler\w*|mantenedor\w*|maintainer|autor|autora|author|criador\w*|creator|contribu\w*|product owner|scrum master|tech lead)\b/;
/** Palavras que só indicam cargo quando começam o trecho ("Caixa", mas não "Caixa Econômica"). */
const ROLE_START = /^(?:caixa|monitor\w*|tutor\w*|tecnic[oa]|secretari[oa]|lider\w*|lead|chefe|socio|socia|autonom[oa]|baba|dev|promotor\w*|administrador\w*)\b/;

export const isOrganization = (text: string): boolean => ORGANIZATION.test(fold(text).trim());

/** No lugar da empresa, quem trabalha por conta própria: "Autônoma", "Freelancer". */
export const isSelfEmployed = (text: string): boolean =>
  /^(?:autonom[oa]|freelancer|freelance|(?:profissional|trabalhador\w*) (?:liberal|autonom[oa])|por conta propria|self-employed)$/.test(fold(text).trim());

/** Começa em minúscula, como a continuação de uma frase. "iFood" e "eBay" são nomes. */
export const startsLow = (text: string): boolean => /^\p{Ll}(?!\p{Ll}{0,2}\p{Lu})/u.test(text);

export function isRole(text: string): boolean {
  const f = fold(text).trim();
  return !ORGANIZATION.test(f) && (ROLE.test(f) || ROLE_START.test(f));
}

/** Só o nome de um cargo ("Jovem aprendiz"), e não uma frase sobre ele ("Atuar como repositor"). */
export function isJobTitle(text: string): boolean {
  const [first = ""] = fold(text).trim().split(/\s+/);
  const phrase = /^(?:\p{L}+[aei]r|busco|procuro|quero|desejo|vaga|oportunidade|uma?|n[ao]|em)$/u.test(first) && !isRole(first);
  return !phrase && isRole(text) && wordCount(text) <= 8;
}

const ACRONYMS = new Set("ti ia rh ux ui qa bi ceo cto cfo coo pmo seo erp api sap aws ios ong sus uti ead mei cad usp".split(" "));

/**
 * Título todo em maiúsculas, como alguns modelos escrevem: "DESENVOLVEDORA WEB" → "Desenvolvedora web". O resto do
 * currículo diz como a pessoa escreve cada palavra ("TypeScript", "Loja Aurora"); as siglas ficam como estão.
 */
export function calmCase(text: string, lines: string[]): string {
  if (!isUpper(text) || text.length < 4) return text;
  const spelled = new Map<string, Set<string>>();
  for (const line of lines) {
    if (isUpper(line)) continue;
    for (const m of line.matchAll(/[\p{L}\d]+/gu)) {
      const key = m[0].toLowerCase();
      // No começo da linha ou da frase, a maiúscula não diz nada.
      const isFirst = !/[\p{L}\d,][^.!?:•·|\p{L}\d]*$/u.test(line.slice(0, m.index));
      if (!isFirst || !/^\p{Lu}\p{Ll}*$/u.test(m[0])) spelled.set(key, (spelled.get(key) ?? new Set()).add(m[0]));
    }
  }
  const words = text.toLowerCase().replace(/[\p{L}\d]+/gu, (word) => {
    const forms = [...(spelled.get(word) ?? [])];
    if (forms.includes(word)) return word;
    const isAcronym = ACRONYMS.has(word) || (word.length > 1 && !/[aeiouáàâãéêíóôõúü\d]/.test(word));
    return forms[0] ?? (isAcronym ? word.toUpperCase() : word);
  });
  return words.replace(/(?:^|[|·•/]\s*|\s[–—-]\s+)\p{Ll}/gu, (c) => c.toUpperCase());
}

/** "Cargo de Analista Financeiro." → "Analista Financeiro". */
export const tidyJobTitle = (text: string): string =>
  text.replace(/\.$/, "").replace(/^(?:cargo|vaga|fun[çc][ãa]o)\s+(?:de|para)\s+(?=\S)/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase());

const PARTICLES = new Set(
  "a o e as os de da do das dos em no na nos nas ao aos à às para por pela pelo com sem y el la los las del of the and for in at to with di della delle il le du des et von und".split(" "),
);

/** Parte das palavras com peso que começa em maiúscula: perto de 1 nos nomes, perto de 0 nas frases. */
function capitalized(text: string): number {
  const words = (text.match(/[\p{L}\d][\p{L}\d.&'’+#-]*/gu) ?? []).filter((w) => !PARTICLES.has(w.toLowerCase()));
  return words.length ? words.filter((w) => /^\d/.test(w) || !startsLow(w)).length / words.length : 0;
}

const ACTIVITY =
  /^(?:atendimento|organizacao|controle|apoio|suporte|auxilio|criacao|desenvolvimento|manutencao|elaboracao|execucao|realizacao|participacao|conferencia|separacao|emissao|implantacao|implementacao|analise|responsavel|acompanhamento|planejamento|preparacao|limpeza|montagem|recebimento|registro|vendas?|fechamento|abertura|cobranca|reposicao|abastecimento|embalagem|entregas?|coleta|lancamento|digitacao|arquivamento|agendamento|triagem|higienizacao|preparo|edicao|gerenciamento|gestao|coordenacao|supervisao|treinamento|orientacao|assistencia|operacao|configuracao|instalacao|conducao|redacao|contato|negociacao)\b/;

/** Começa pelo que se faz: "Atendimento ao Cliente". */
export const isActivity = (text: string): boolean => ACTIVITY.test(fold(text).trim());

/** Frase ou item de lista, e não um título: várias palavras e quase nenhuma maiúscula. */
export function isSentence(text: string): boolean {
  const first = text.trim().split(/\s+/)[0] ?? "";
  if (isRole(first) || isOrganization(text)) return false;
  return capitalized(text) < (isActivity(text) ? 0.75 : wordCount(text) >= 5 ? 0.5 : 0);
}

/** Nome próprio, cargo ou empresa: pode completar o título de um item. */
export function isName(text: string): boolean {
  if (isSelfEmployed(text.split(/\s[·|]\s/)[0]!)) return true;
  if (isSentence(text)) return false;
  return isOrganization(text) || isRole(text) || (capitalized(text) >= 0.75 && wordCount(text) <= 12);
}

// ───────────────────────── Rótulos ("Cargo: …") ─────────────────────────

export type LineLabel = "title" | "organization" | "period" | "place" | "activities" | "technologies" | "status";

const LABELS: [RegExp, LineLabel][] = [
  [/^(?:cargo|funcao|posicao|ocupacao|curso|role|position|job title|puesto|course)$/, "title"],
  [/^(?:empresa|empregador|organizacao|instituicao(?: de ensino)?|company|employer|institution)$/, "organization"],
  [/^(?:periodo|datas?|duracao|period|dates?)$/, "period"],
  [/^(?:local|localidade|localizacao|cidade|location)$/, "place"],
  [/^(?:(?:principais )?(?:atividades|atribuicoes|responsabilidades)(?: (?:exercidas|desenvolvidas|realizadas|principais))?|descricao|(?:key )?responsibilities|activities|description)$/, "activities"],
  [/^(?:(?:principais )?(?:tecnologias?|ferramentas)(?: (?:utilizadas|usadas|e ferramentas))?|stack|tech stack|technologies|tools)$/, "technologies"],
  [/^(?:situacao|status)$/, "status"],
];

/** "Cargo: Auxiliar de Logística" → { label: "title", value: "Auxiliar de Logística" }. */
export function labelOf(text: string): { label: LineLabel; value: string } | null {
  const m = text.match(/^([\p{L} ]{3,40}?)\s*:\s*(.*)$/u);
  if (!m) return null;
  const name = fold(m[1]!).replace(/\s+/g, " ").trim();
  const hit = LABELS.find(([re]) => re.test(name));
  return hit ? { label: hit[1], value: m[2]!.trim() } : null;
}
