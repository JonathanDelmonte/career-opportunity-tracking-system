import { isValidDateParts, type DateParts } from "@/lib/dates";
import { addDays, zonedParts } from "@/lib/timezone";
import { CONNECTIVES, LANGUAGES, NUMBERS, Phrase } from "@/modules/phrase/phrase";
import { readExcludedPlaces, readPlaces } from "@/modules/phrase/places";
import { normalizeText } from "@/modules/sources/text";
import type { EventFormat } from "@/generated/prisma/enums";
import { cleanCategories, type EventCategory } from "./categories";
import { EMPTY_CRITERIA, narrowPlaces, type EventCriteria } from "./criteria";
import { dayIso } from "./normalize";

/**
 * Lê uma busca escrita em português ("Workshops gratuitos de inteligência artificial na Europa") e a
 * transforma em filtros. São regras, sem IA: funciona sem chave, na hora, e a pessoa vê e corrige o que
 * foi entendido. O que sobra da frase vira palavra-chave.
 */

export interface Interpretation {
  criteria: EventCriteria;
  /** Partes da frase que não viraram filtro nem palavra-chave. */
  ignored: string[];
}

export interface InterpretContext {
  now: Date;
  timeZone: string;
  /** Cidade do perfil, para "na minha cidade". */
  home?: string | null;
}

// ───────────────────────────── Vocabulário ─────────────────────────────

const WEEKDAYS: Record<string, number> = { segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 };

/** Nomes e sinônimos próximos das categorias. As expressões mais longas vêm antes. */
const CATEGORY_WORDS: [string, EventCategory[]][] = [
  ["feiras? de (?:empregos?|estagios?|carreiras?|recrutamento|profissoes)", ["TRADE_FAIR", "CAREER"]],
  ["feiras? (?:profissiona(?:l|is)|de negocios|empresaria(?:l|is)|comercia(?:l|is))", ["TRADE_FAIR"]],
  ["engenharia de software|desenvolvimento de (?:software|sistemas|aplicativos|apps)|desenvolvimento (?:web|mobile)|programacao|programador(?:es|as?)?|desenvolvedor(?:es|as?)?|devs?|softwares?", ["SOFTWARE"]],
  ["inteligencias? artificia(?:l|is)|ia generativa|ia|ai|artificial intelligence", ["AI"]],
  ["tecnologia da informacao|tecnologias?|tecnologic[oa]s?|tech|ti|informatica|technology", ["TECHNOLOGY"]],
  ["empreendedorismo|empreendedor(?:es|as?)?|empreender|entrepreneurship", ["ENTREPRENEURSHIP"]],
  ["startups?|start ups?", ["STARTUPS"]],
  ["inovacao|inovacoes|inovador(?:es|as?)?|innovation", ["INNOVATION"]],
  ["mundo dos negocios|negocios?|business|empresaria(?:l|is)|corporativ[oa]s?|empresas?", ["BUSINESS"]],
  ["marketing digital|marketing|publicidade|propaganda", ["MARKETING"]],
  ["mercado financeiro|financas|financeir[oa]s?|investimentos?|economia", ["FINANCE"]],
  ["design grafico|design(?! thinking)|designers?", ["DESIGN"]],
  ["audiovisua(?:l|is)|cinema|producao de videos?|filmes?|televisao", ["AUDIOVISUAL"]],
  ["engenharias?|engenheir[oa]s?|engineering", ["ENGINEERING"]],
  ["ciencias?(?! de dados| da computacao| dos dados)|cientific[oa]s?|cientistas?(?! de dados)|science", ["SCIENCE"]],
  ["educacao(?! financeira)|educaciona(?:l|is)|ensino|education", ["EDUCATION"]],
  ["mercado de trabalho|carreiras?|empregos?|empregabilidade|recrutamento|estagios?|career", ["CAREER"]],
  ["workshops?|oficinas?|mini ?cursos?|mao na massa|maos na massa", ["WORKSHOP"]],
  ["congressos?|conferencias?|summits?|simposios?|seminarios?|foruns?|palestras?|conferences?", ["CONFERENCE"]],
  ["feiras?|trade shows?", ["TRADE_FAIR"]],
  ["universitari[oa]s?|academic[oa]s?|universidades?|faculdades?|estudantes?", ["UNIVERSITY"]],
  ["networking|meetups?|meet ups?|happy hours?", ["NETWORKING"]],
];

/** Assuntos fora das categorias, com o nome que recebem nas fontes de outros idiomas. */
const TOPICS: [RegExp, string[]][] = [
  [/\bcienci[a]s? (?:de|dos) dados\b/, ["data science"]],
  [/\bengenharia de dados\b/, ["data engineering"]],
  [/\banalise de dados\b/, ["data analytics"]],
  [/\bbancos? de dados\b/, ["database"]],
  [/\b(?:ciberseguranca|seguranca (?:da informacao|digital|cibernetica)|cyberseguranca)\b/, ["cybersecurity", "cybersécurité", "security"]],
  [/\b(?:computacao em )?nuvem\b/, ["cloud"]],
  [/\bdesenvolvimento de (?:jogos|games)\b/, ["game", "jeux vidéo"]],
  [/\bdados\b/, ["data", "données"]],
  [/\bmulher(?:es)?\b/, ["women", "femmes"]],
  [/\b(?:jogos?|games?)\b/, ["game", "jeux"]],
  [/\brobotica\b/, ["robot"]],
  [/\bsaude mental\b/, ["mental health", "santé mentale"]],
  [/\bsaude\b/, ["health", "santé"]],
  [/\b(?:sustentabilidade|sustentave(?:l|is))\b/, ["sustainab", "durable"]],
  [/\b(?:meio ambiente|ambienta(?:l|is)|clima|mudancas climaticas)\b/, ["climate", "climat", "environment"]],
  [/\bmusica\b/, ["music", "musique"]],
  [/\bfotografia\b/, ["photo"]],
  [/\blideranca\b/, ["leadership"]],
  [/\bgestao de projetos\b/, ["project management", "gestion de projet"]],
  [/\b(?:gestao de pessoas|recursos humanos|rh)\b/, ["human resources", "ressources humaines"]],
  [/\bgestao\b/, ["management", "gestion"]],
  [/\bprodutos? digitais\b/, ["product"]],
  [/\bvendas\b/, ["sales", "vente"]],
  [/\b(?:comercio eletronico|e ?commerce)\b/, ["ecommerce", "e-commerce"]],
  [/\b(?:agronegocios?|agricultura|agro)\b/, ["agri", "agtech"]],
  [/\benergias? renovave(?:l|is)\b/, ["renewable energy", "énergie renouvelable"]],
  [/\benergia\b/, ["energy", "énergie"]],
  [/\bimpacto social\b/, ["social impact", "impact social"]],
  [/\bcriancas?\b/, ["kids", "enfants"]],
  [/\b(?:jovens|jovem|juventude|adolescentes?)\b/, ["youth", "jeunes"]],
  [/\b(?:direito|juridic[oa]s?)\b/, ["legal", "droit"]],
  [/\barquitetura\b/, ["architect"]],
  [/\bmoda\b/, ["fashion", "mode"]],
  [/\beducacao financeira\b/, ["financial literacy", "éducation financière"]],
  [/\b(?:cripto|criptomoedas?)\b/, ["crypto", "bitcoin", "blockchain"]],
  [/\btestes? de software\b/, ["software testing"]],
  [/\b(?:codigo aberto|software livre)\b/, ["open source"]],
  [/\bacessibilidade\b/, ["accessib"]],
  [/\b(?:inclusao|diversidade)\b/, ["inclusion", "diversity"]],
  [/\bidiomas?\b/, ["language", "langue"]],
  [/\bcursos?\b/, ["course", "formation"]],
  [/\b(?:treinamentos?|capacitacao|capacitacoes)\b/, ["training", "formation"]],
  [/\bpesquisa\b/, ["research", "recherche"]],
  [/\bexperiencia do usuario\b/, ["ux", "user experience"]],
  [/\blogistica\b/, ["logistics", "logistique"]],
  [/\bfisica\b/, ["physics", "physique"]],
  [/\bquimica\b/, ["chemistry", "chimie"]],
  [/\bmatematicas?\b/, ["math"]],
  [/\bbiologia\b/, ["biolog"]],
  [/\bastronomia\b/, ["astronom"]],
  [/\bhistoria\b/, ["history", "histoire"]],
  [/\bpsicologia\b/, ["psycholog"]],
  [/\brealidade virtual\b/, ["virtual reality", "VR"]],
];

/** Palavras que ligam a frase ou falam da própria busca. */
const NOISE = new Set([
  ...CONNECTIVES,
  ...("rolar rolando rola acontecer acontece acontecem acontecendo ira irao participar ir " +
    "evento eventos encontro encontros todo todos toda todas tudo algum alguma alguns algumas qualquer area areas tema temas assunto assuntos ramo setor voltado voltada voltados voltadas relacionado relacionados relacionada relacionadas ligados ligado " +
    "aberto abertos aberta abertas disponivel disponiveis proximo proximos proxima proximas futuro futuros novo novos nova novas melhor melhores bom bons boa boas grande grandes principal principais interessante interessantes legal legais importante importantes " +
    "perto regiao cidade cidades estado estados pais paises lugar interior dia dias data datas mes meses semana semanas ano anos favor aqui ja ainda tambem mais muito so somente apenas cujo cuja area internacional nacional profissional profissionais presencialmente comecando inicio final tipo tipos " +
    "event events in on at the of for next upcoming about and").split(" "),
]);
/** "pesquisa" e "legal" só são ruído no começo da frase ("pesquisa eventos de..."). */
const TOPIC_WHEN_LATE = new Set(["pesquisa", "legal"]);

// ───────────────────────────── Datas ─────────────────────────────

type Dates = Pick<EventCriteria, "horizonDays" | "from" | "until">;

const lastDay = (year: number, month: number): DateParts => ({ year, month, day: new Date(Date.UTC(year, month, 0)).getUTCDate() });

interface Moment {
  start: DateParts;
  end: DateParts;
  hasYear: boolean;
}

/** "dt10x3x0", "mt3x2027", "yr2027" → primeiro e último dia. Sem ano, vale a próxima ocorrência. */
function moment(token: string, today: DateParts): Moment | null {
  const iso = dayIso(today);
  const dt = /^dt(\d+)x(\d+)x(\d+)$/.exec(token);
  if (dt) {
    const [day, month, y] = dt.slice(1).map(Number) as [number, number, number];
    const at = (year: number): DateParts | null => (isValidDateParts(year, month, day) ? { year, month, day } : null);
    const d = y ? at(y) : ((c) => (c && dayIso(c) >= iso ? c : at(today.year + 1)))(at(today.year));
    return d && { start: d, end: d, hasYear: y > 0 };
  }
  const mt = /^mt(\d+)x(\d+)$/.exec(token);
  if (mt) {
    const [month, y] = [Number(mt[1]), Number(mt[2])];
    const year = y || (month >= today.month ? today.year : today.year + 1);
    return { start: { year, month, day: 1 }, end: lastDay(year, month), hasYear: y > 0 };
  }
  const yr = /^yr(\d+)$/.exec(token);
  return yr && { start: { year: Number(yr[1]), month: 1, day: 1 }, end: { year: Number(yr[1]), month: 12, day: 31 }, hasYear: true };
}

function readDates(p: Phrase, today: DateParts & { weekday: number }): Dates {
  const out: Dates = { horizonDays: null, from: null, until: null };
  const iso = dayIso(today);
  const set = (from: DateParts | null, until: DateParts | null): boolean => {
    // Uma janela inteira no passado não acha nada: o Farol só guarda eventos por vir.
    if (until && dayIso(until) < iso) return false;
    if (from && dayIso(from) > iso) out.from = dayIso(from);
    if (until) out.until = dayIso(until);
    return true;
  };
  const DATE = "(dt\\d+x\\d+x\\d+|mt\\d+x\\d+|yr\\d+)";
  const number = (text: string) => Number(text) || NUMBERS[text] || 0;

  // Intervalos: "de 10 a 12 de março", "entre março e junho"
  p.take(`(?:de |do |entre |entre os |entre o |dos |nos |dias? )*${DATE} (?:a|ate|e|ao|ate o|e o|ao dia)(?: dia)? ${DATE}`, "date", (m) => {
    const [a, b] = [moment(m[1]!, today), moment(m[2]!, today)];
    if (!a || !b) return false;
    let start = a.start;
    if (b.hasYear && !a.hasYear) start = { ...start, year: b.end.year };
    if (dayIso(start) > dayIso(b.end) && !a.hasYear) start = { ...start, year: start.year - 1 };
    return set(start, b.end);
  });
  p.take(`(?:ate|antes de|antes do)(?: o)?(?: dia| fim de| final de| mes de)? ${DATE}`, "date", (m) => set(null, moment(m[1]!, today)?.end ?? null));
  p.take(`(?:a partir d[eo]|desde|depois d[eo]|apos)(?: dia| o dia)? ${DATE}`, "date", (m) => set(moment(m[1]!, today)?.start ?? null, null));
  p.take(`(?:n?o )?(primeiro|segundo|1o?|2o?) semestre(?: d[eo])?(?: (yr\\d+|ano que vem|proximo ano))?`, "date", (m) => {
    const second = /^(segundo|2)/.test(m[1]!);
    const asked = /^yr(\d+)/.exec(m[2] ?? "")?.[1];
    const year = asked ? Number(asked) : m[2] ? today.year + 1 : !second && today.month > 6 ? today.year + 1 : today.year;
    return set({ year, month: second ? 7 : 1, day: 1 }, second ? { year, month: 12, day: 31 } : { year, month: 6, day: 30 });
  });
  p.take(`(?:em |no dia |dia |de |do |para |durante |no mes de |mes de |no ano de |no )?${DATE}`, "date", (m) => {
    const at = moment(m[1]!, today);
    return at ? set(at.start, at.end) : false;
  });

  // Prazos: "nos próximos 60 dias", "em 2 semanas"
  p.take(/ ((?:n[oa]s |pel[oa]s |para [oa]s |d[oa]s |em |dentro de |daqui a |ate |durante [oa]s )?)(proxim[oa]s )?(\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|sessenta|noventa) (dias?|semanas?|mes|meses|anos?)(?= )/, "date", (m, first) => {
    // "workshop de 2 dias" fala da duração.
    if (!m[1] && !m[2] && p.words[first - 1]?.norm === "de") return false;
    const unit = m[4]!.startsWith("dia") ? 1 : m[4]!.startsWith("semana") ? 7 : m[4]!.startsWith("ano") ? 365 : 30;
    out.horizonDays = Math.min(730, Math.max(1, number(m[3]!) * unit));
  });
  p.take(/ (?:n[oa]s |d[oa]s |pel[oa]s )?proxim[oa]s (dias|semanas|meses|anos)(?= )/, "date", (m) => {
    out.horizonDays = { dias: 15, semanas: 30, meses: 90, anos: 365 }[m[1]!]!;
  });
  p.take("(?:no )?proximo semestre", "date", () => void (out.horizonDays = 180));

  const sunday = addDays(today, 7 - today.weekday);
  const days: [string, () => boolean][] = [
    ["depois de amanha", () => set(addDays(today, 2), addDays(today, 2))],
    ["(?:hoje|esta) a? ?noite|hoje", () => set(null, today)],
    ["amanha", () => set(addDays(today, 1), addDays(today, 1))],
    ["(?:n[oa] |nest[ea] |dest[ea] |est[ea] |d[oa] )?(?:proximo )?(?:fim|final) de semana que vem", () => set(addDays(sunday, 6), addDays(sunday, 7))],
    // De segunda a sexta é o sábado seguinte; no próprio fim de semana, o que resta dele.
    ["(?:n[oa]s? |nest[ea] |ness[ea] |dest[ea] |est[ea] |d[oa]s? )?(?:proximo )?(?:fim|final|fins|finais) de semana|(?:n[oa] )?fds", () => set(today.weekday >= 6 ? null : addDays(sunday, -1), sunday)],
    ["(?:n?[ae]st[ae] |dest[ae] |ness[ae] |ess[ae] |d[ae]st[ae] )(?:mesma )?semana", () => set(null, sunday)],
    ["(?:n?a |da )?(?:semana que vem|proxima semana|semana seguinte)", () => set(addDays(sunday, 1), addDays(sunday, 7))],
    ["(?:n?est[ae]|dest[ae]|ness[ae]|ess[ae]) mes", () => set(null, lastDay(today.year, today.month))],
    ["(?:n?o |do )?(?:mes que vem|proximo mes)", () => {
      const first = addDays(lastDay(today.year, today.month), 1);
      return set(first, lastDay(first.year, first.month));
    }],
    ["(?:ainda )?(?:n?est[ae]|dest[ae]|ness[ae]|ess[ae]) ano", () => set(null, { year: today.year, month: 12, day: 31 })],
    ["(?:n?o |do )?(?:ano que vem|proximo ano)", () => set({ year: today.year + 1, month: 1, day: 1 }, { year: today.year + 1, month: 12, day: 31 })],
  ];
  for (const [pattern, apply] of days) p.take(pattern, "date", apply);
  p.take(/ (?:n[oa] |nest[ea] |est[ea] |proxim[oa] )(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?: feira)?(?: que vem)?(?= )/, "date", (m) => {
    const ahead = (WEEKDAYS[m[1]!]! - today.weekday + 7) % 7;
    return set(addDays(today, ahead), addDays(today, ahead));
  });
  return out;
}

// ───────────────────────────── Palavras-chave ─────────────────────────────

const MAX_KEYWORDS = 15;

/** Junta uma expressão com os nomes que o assunto recebe em outros idiomas. */
function expand(phrase: string): string[] {
  const norm = normalizeText(phrase);
  const out = [phrase];
  for (const [re, terms] of TOPICS) {
    if (!re.test(norm)) continue;
    for (const term of terms) out.push(norm.replace(re, term).replace(/\s+/g, " ").trim());
    break;
  }
  return out;
}

/** O que sobrou da frase: as alternativas de cada parte, combinadas com as das outras. */
function readKeywords(p: Phrase): string[] {
  const parts = p.leftovers(NOISE, { late: TOPIC_WHEN_LATE, starts: /^eventos?$/ });
  if (!parts.length) return [];

  let phrases: string[] = [""];
  for (const part of parts) {
    const options = part.flatMap(expand);
    phrases = phrases.flatMap((base) => options.map((o) => `${base} ${o}`.trim()));
    if (phrases.length > 60) phrases = phrases.slice(0, 60);
  }
  return [...new Map(phrases.map((x) => [normalizeText(x), x])).values()].slice(0, MAX_KEYWORDS);
}

// ───────────────────────────── Leitura completa ─────────────────────────────

export function interpretQuery(raw: string, ctx: InterpretContext): Interpretation {
  const p = new Phrase(raw);
  const today = zonedParts(ctx.now, ctx.timeZone);
  const criteria: EventCriteria = { ...EMPTY_CRITERIA, ...readDates(p, today) };
  // Datas que sobraram são as que já passaram.
  p.ignoreDates();

  p.take("(?:totalmente |100 )?(?:gratis|gratuit[oa]s?|de graca|sem custos?|free|entrada franca|entrada livre|0800)", "free", () => void (criteria.freeOnly = true));
  // O que o Farol não filtra: melhor dizer do que devolver uma lista vazia.
  p.take("pagos?|pagas?|(?:de|pela|a) (?:manha|tarde|noite)|com certificados?|certificados?|inscricoes abertas|com vagas", "ignored");

  const languages = new Set<string>();
  p.take(`(?:em|na lingua|lingua|falados? em) (${Object.keys(LANGUAGES).join("|")})`, "language", (m) => void languages.add(LANGUAGES[m[1]!]!));

  const formats = new Set<EventFormat>();
  p.take("(?:sem ser|exceto|nao|que nao sejam?) (?:os? )?(?:online|virtua(?:l|is)|remotos?)", "format", () => void formats.add("ONSITE"));
  p.take("(?:sem ser|exceto|nao|que nao sejam?) (?:os? )?presencia(?:l|is)", "format", () => void formats.add("ONLINE"));
  p.take("presencia(?:l|is)", "format", () => void formats.add("ONSITE"));
  p.take("hibrid[oa]s?", "format", () => void formats.add("HYBRID"));
  let alsoOnline = false;
  p.take("(e |ou )?(?:online|on line|virtua(?:l|is)|remot[oa]s?|a distancia|ead|pela internet|webinars?|webinarios?|lives?)", "format", (m) => {
    formats.add("ONLINE");
    alsoOnline ||= m[1] !== undefined;
  });

  const excluded = readExcludedPlaces(p);
  p.take("(?:sem|exceto|menos|que nao sejam?|tirando) (?!ser |nada )([a-z0-9+#]+)", "excluded", (m) => {
    if (NOISE.has(m[1]!) || /^(dt|mt|yr)\d/.test(m[1]!)) return false;
    criteria.excludedKeywords = [...criteria.excludedKeywords, m[1]!];
  });

  // Assuntos de várias palavras saem antes: "engenharia de dados" não é engenharia, nem "educação financeira", educação.
  const categories = new Set<EventCategory>();
  for (const source of TOPICS.map(([re]) => re.source.replace(/\\b/g, "")).filter((s) => s.includes(" "))) p.take(source, "topic");
  const topics = p.words.filter((w) => w.used === "topic");
  const place = readPlaces(p, ctx.home ?? null, NOISE);
  for (const [pattern, codes] of CATEGORY_WORDS) p.take(pattern, "category", () => codes.forEach((c) => categories.add(c)));
  for (const w of topics) w.used = null;

  Object.assign(criteria, place, { excludedCountries: [...new Set([...excluded, ...place.excludedCountries])] });
  if (alsoOnline && (place.cities.length || place.places.length) && formats.size === 1) formats.add("ONSITE");
  criteria.categories = cleanCategories([...categories]);
  criteria.formats = (["ONSITE", "ONLINE", "HYBRID"] as const).filter((f) => formats.has(f));
  criteria.languages = [...languages];
  criteria.keywords = readKeywords(p);
  return { criteria: narrowPlaces(criteria), ignored: p.ignored() };
}
