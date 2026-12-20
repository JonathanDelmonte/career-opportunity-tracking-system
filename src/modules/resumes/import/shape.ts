/**
 * O que um trecho de currículo parece ser (cargo, empresa, cidade, item de lista…), só pelo jeito de
 * estar escrito. São pistas, não certezas: o que sair errado a pessoa corrige na conferência.
 */
import { BRAZIL_STATES, findBrazilState } from "@/lib/brazil";
import { COUNTRY_NAMES } from "@/lib/locale-names";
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

/** O lugar escrito no trecho, sem a modalidade: "Contagem, Minas Gerais, Brasil (remoto)" → "Contagem, Minas Gerais, Brasil". */
export function placeOf(text: string): string | null {
  const t = text.trim().replace(/\.$/, "").replace(LAST_MODE, "");
  if (!t || isOrganization(t)) return null;
  if (locationOf(t)) return t;
  const parts = t.split(/\s*[,/]\s*|\s+[–—-]\s+/);
  const named = parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^\p{Lu}/u.test(p) && wordCount(p) <= 5);
  return named && REGIONS.has(fold(parts[parts.length - 1]!)) ? t : null;
}

/** Cidade e estado de "Contagem/MG", "Contagem, Minas Gerais, Brasil" ou "London, United Kingdom". */
export function cityOf(text: string): { city: string; state: string } | null {
  const brazil = locationOf(text);
  if (brazil) return brazil;
  const place = placeOf(text);
  if (!place) return null;
  const [city = "", region = ""] = place.split(/\s*[,/]\s*|\s+[–—-]\s+/);
  return { city, state: findBrazilState(region)?.code ?? "" };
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

/** Só diz onde ou como se trabalha: cidade, "Remoto", "Belo Horizonte, MG (híbrido)". */
export const isPlace = (text: string): boolean => ONLY_MODE.test(text.trim()) || placeOf(text) !== null;

// ───────────────────────── Cargos, empresas e itens ─────────────────────────

const ORGANIZATION =
  /^(?:[ao]s? |the )?(?:empresa|lojas?|mercado|supermercados?|mercearia|padaria|confeitaria|farmacia|drogaria|restaurante|lanchonete|pizzaria|hotel|pousada|academia|salao|clinica|hospital|laboratorio|escola|colegio|creche|universidade|faculdade|centro|instituto|fundacao|associacao|ong|igreja|paroquia|sindicato|cooperativa|prefeitura|camara|secretaria (?:de|da|do|municipal|estadual)|ministerio|tribunal|governo|banco|caixa economica|agencia|estudio|escritorio|consultorio|construtora|transportadora|transportes|industria|fabrica|grupo|startup|projeto|museu|biblioteca|senai|senac|sesi|sesc|sebrae|etec|fatec|cefet|university|college|school|institute|bank|company)\b|\b(?:ltda|eireli|s\.a|s\/a|inc|ltd|llc|gmbh|corp|srl)\.?$/;

const ROLE =
  /\b(?:estagiari[oa]|estagio|trainee|aprendiz\w*|bolsista|assistente|auxiliar|ajudante|analista|especialista|atendente|operador\w*|recepcionista|vendedor\w*|balconista|repositor\w*|estoquista|entregador\w*|motorista|garcom|garconete|cozinheir[oa]|cuidador\w*|professor\w*|instrutor\w*|educador\w*|tradutor\w*|redator\w*|jornalista|fotograf[oa]|designer|desenvolvedor\w*|programador\w*|engenheir[oa]|arquitet[oa]|consultor\w*|coordenador\w*|supervisor\w*|gerente|diretor\w*|gestor\w*|encarregad[oa]|fundador\w*|voluntari[oa]|pesquisador\w*|cientista|enfermeir[oa]|medic[oa]|fisioterapeuta|psicolog[oa]|nutricionista|dentista|advogad[oa]|contador\w*|economista|comprador\w*|representante|freelancer|developer|engineer|manager|assistant|intern|analyst|specialist|teacher|clerk|cashier|waiter|waitress|driver|nurse|coordinator|director|founder|volunteer|researcher|consultant|technician|operator|desarrollador\w*|ingenier[oa]|sviluppator\w*|developpeu\w*|entwickler\w*|mantenedor\w*|maintainer|autor|autora|author|criador\w*|creator|contribu\w*|product owner|scrum master|tech lead)\b/;
/** Palavras que só indicam cargo quando começam o trecho ("Caixa", mas não "Caixa Econômica"). */
const ROLE_START = /^(?:caixa|monitor\w*|tutor\w*|tecnic[oa]|secretari[oa]|lider\w*|lead|chefe|socio|socia|autonom[oa]|baba|dev|promotor\w*|administrador\w*)\b/;

export const isOrganization = (text: string): boolean => ORGANIZATION.test(fold(text).trim());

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

/** "Cargo de Analista Financeiro." → "Analista Financeiro". */
export const tidyJobTitle = (text: string): string =>
  text.replace(/\.$/, "").replace(/^(?:cargo|vaga|fun[çc][ãa]o)\s+(?:de|para)\s+(?=\S)/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase());

const PARTICLES = new Set(
  "a o e as os de da do das dos em no na nos nas ao aos à às para por pela pelo com sem y el la los las del of the and for in at to with di della delle il le du des et von und".split(" "),
);

/** Parte das palavras com peso que começa em maiúscula: perto de 1 nos nomes, perto de 0 nas frases. */
function capitalized(text: string): number {
  const words = (text.match(/[\p{L}\d][\p{L}\d.&'’+#-]*/gu) ?? []).filter((w) => !PARTICLES.has(w.toLowerCase()));
  return words.length ? words.filter((w) => /^[\p{Lu}\d]/u.test(w)).length / words.length : 0;
}

const ACTIVITY =
  /^(?:atendimento|organizacao|controle|apoio|suporte|auxilio|criacao|desenvolvimento|manutencao|elaboracao|execucao|realizacao|participacao|conferencia|separacao|emissao|implantacao|implementacao|analise|responsavel|acompanhamento|planejamento|preparacao|limpeza|montagem|recebimento|registro|vendas?|fechamento|abertura|cobranca|reposicao|abastecimento|embalagem|entregas?|coleta|lancamento|digitacao|arquivamento|agendamento|triagem|higienizacao|preparo|edicao|gerenciamento|gestao|coordenacao|supervisao|treinamento|orientacao|assistencia|operacao|configuracao|instalacao|conducao|redacao|contato|negociacao)\b/;

/** Frase ou item de lista, e não um título: várias palavras e quase nenhuma maiúscula. */
export function isSentence(text: string): boolean {
  const first = text.trim().split(/\s+/)[0] ?? "";
  if (isRole(first) || isOrganization(text)) return false;
  return capitalized(text) < (ACTIVITY.test(fold(text).trim()) ? 0.75 : wordCount(text) >= 5 ? 0.5 : 0);
}

/** Nome próprio, cargo ou empresa: pode completar o título de um item. */
export function isName(text: string): boolean {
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
