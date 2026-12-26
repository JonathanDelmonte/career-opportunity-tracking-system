import { CITIES_MAX, EXCLUDED_MAX, KEYWORDS_MAX, MAX_AGE_OPTIONS } from "@/modules/operations/options";
import { placeCodeLabel, STATE_CODE } from "@/modules/events/place-codes";
import { CONNECTIVES, LANGUAGES, NUMBERS, OF_WORDS, Phrase } from "@/modules/phrase/phrase";
import { readExcludedPlaces, readPlaces } from "@/modules/phrase/places";
import { CONTRACT_TYPES, WORK_MODES } from "@/modules/profiles/labels";
import { jobPlaceLabel, readJobPlace } from "@/modules/search/places";
import { areasNamed, COMPOUNDS, interleave, shareWords, similarTerms } from "@/modules/search/vocabulary";
import { AREAS } from "@/modules/sources/areas";
import { SENIORITIES, type Seniority } from "@/modules/sources/classify";
import { expandScope } from "@/modules/sources/location";
import type { WorkMode } from "@/generated/prisma/enums";
import { EMPTY_SEARCH, LEVEL_OF, type ContractType, type JobSearch } from "./criteria";

/**
 * Lê uma busca de vagas escrita em português ("Estágio em marketing em Juiz de Fora") e a transforma em
 * filtros. São regras, sem IA: funciona sem chave, na hora, e a pessoa vê e corrige o que foi entendido.
 */

export interface JobInterpretation {
  criteria: JobSearch;
  /** Partes da frase que não viraram filtro nem palavra-chave. */
  ignored: string[];
}

const NOISE = new Set([
  // "Pesquisa" também é uma área de trabalho.
  ...CONNECTIVES.filter((w) => w !== "pesquisa"),
  ...("vaga vagas emprego empregos trabalho trabalhos trabalhar trabalhando trabalhe oportunidade oportunidades cargo cargos posicao posicoes funcao funcoes profissao profissoes profissional profissionais " +
    "pessoa pessoas candidato candidatos contratar contratando contrata contratam contratacao atuar atuando atuacao carreira area areas setor setores ramo segmento empresa empresas companhia " +
    "aberto abertos aberta abertas disponivel disponiveis publicada publicadas publicado publicados postada postadas anunciada anunciadas anuncio anuncios recente recentes novo novos nova novas ultima ultimas ultimos " +
    "melhor melhores bom bons boa boas algum alguma alguns algumas qualquer todo todos toda todas tudo tipo tipos nivel inicio programa programas perto regiao cidade cidades estado estados pais paises lugar interior estudante estudantes formado formados formada formadas graduando graduanda graduandos cursando " +
    "dia dias mes meses semana semanas ano anos hoje aqui ja ainda tambem mais muito so somente apenas favor internacional nacional gostam gosto interesse interessado interessada iniciar comecar meio " +
    "job jobs work position positions role roles hiring vacancy vacancies opening openings looking for in at on the an of and or").split(" "),
]);

// ───────────────────────────── Vocabulário ─────────────────────────────

const CONTRACT_WORDS: [string, ContractType[]][] = [
  ["(?:programas? de )?(?:estagi(?:os?|ari[oa]s?)|internships?|interns?)", ["INTERNSHIP"]],
  ["(?:programas? de )?trainees?", ["TRAINEE"]],
  ["(?:programas? de )?(?:(?:jovem|jovens|menor|menores) aprendiz(?:es)?|aprendiz(?:es)?|aprendizage(?:m|ns)|apprentices?(?:hips?)?)", ["APPRENTICESHIP"]],
  ["programas? de formacao(?: de talentos| profissional)?", ["TRAINEE", "APPRENTICESHIP"]],
  ["(?:regime |contrato )?clt|(?:com )?carteira (?:assinada|de trabalho)|com carteira", ["CLT"]],
  ["(?:regime |contrato )?pj|(?:como )?pessoa juridica|(?:como )?mei", ["PJ"]],
  ["freelancers?|freelances?|freelas?|frilas?|autonom[oa]s?|por projeto", ["FREELANCE"]],
  ["temporari[oa]s?|(?:por |de )?(?:tempo|prazo) determinado|sazona(?:l|is)|por temporada", ["TEMPORARY", "FIXED_TERM"]],
  ["voluntari[oa]s?|voluntariado|volunteer(?:ing)?", ["VOLUNTEER"]],
  ["efetiv[oa]s?|permanentes?|(?:por )?(?:tempo|prazo) indeterminado", ["CLT", "PERMANENT"]],
];

const LEVEL_WORDS: [string, Seniority][] = [
  ["(?:n[io]vel )?(?:juniors?|juniores|jr|entry level)", "JUNIOR"],
  ["(?:nivel )?(?:plen[oa]s?|pl|mid level)", "MID"],
  ["(?:nivel )?(?:seniors?|seniores|sr)", "SENIOR"],
  ["(?:cargos? de |vagas? de |posic(?:ao|oes) de )?(?:lideranca|chefia)|cargos? (?:de gestao|gerencia(?:l|is))", "LEAD"],
];

/** Nomes de cidades que, numa busca de vagas, são quase sempre a profissão ou a atividade. "Vigia, PA" continua sendo a cidade. */
const NOT_CITIES = /^(?:vigia|pedreira|florestal)$/;

/** Quem está começando: qualquer nível de entrada. */
const NO_EXPERIENCE = "(?:sem|que nao (?:exij|exig|pec|ped|precis)\\w*|nao (?:exig|ped|precis)\\w*)(?: (?:de|ter|exigir|pedir|precisar de))? experiencia(?: previa| anterior| profissional)?";
const BEGINNER = `(?:meu |o )?primeiro emprego|iniciantes?|(?:para )?(?:os )?jovens(?: talentos| profissionais)?|(?:em |no |de )?inicio de carreira|(?:quem esta )?(?:comecando|iniciando)(?: (?:n?a )?carreira)?|${NO_EXPERIENCE}`;
const ENTRY_LEVELS: Seniority[] = ["INTERN", "APPRENTICE", "TRAINEE", "JUNIOR"];

/** O mesmo contrato ou nível escrito de outros jeitos nos títulos, para quando a pessoa não o quer. */
const UNWANTED: [RegExp, string[]][] = [
  [/^estagi/, ["estágio", "estagiário", "estagiária", "intern", "internship"]],
  [/^trainee/, ["trainee"]],
  [/^aprendiz/, ["aprendiz", "apprentice"]],
  [/^junior/, ["júnior", "jr"]],
  [/^plen/, ["pleno", "pl"]],
  [/^senior/, ["sênior", "sr"]],
  [/^temporari/, ["temporário", "temporária", "temporary"]],
  [/^freela/, ["freelance", "freelancer"]],
];

const MONEY = "(?: (?:mil|k|reais|euros?|dolares?|bruto|liquido|por|mes|hora|ano|mensa(?:l|is)|anua(?:l|is)))";
const PAY = "(?:salarios?|remuneracao|pretensao(?: salarial)?|bolsa(?: auxilio)?(?! de estudo))";
const GOOD = "(?:bo[mn]s?|boas?|alt[oa]s?|otim[oa]s?|melhor(?:es)?|competitiv[oa]s?)";
const LANGUAGE = `(?:${Object.keys(LANGUAGES).join("|")})`;

/** O que o Farol não filtra. Melhor dizer do que devolver uma lista que parece atender ao pedido. */
const UNSUPPORTED = [
  `(?:(?:com|e|de|que) )*(?:${GOOD} )?${PAY}(?: (?:de|a|e|acima|partir|maior(?:es)?|minimo|minima|mais|que|ate|entre|no|r|${GOOD}|fix[oa]|\\d[\\d ]*))+${MONEY}*|(?:com |de |e )?${GOOD} ${PAY}|com ${PAY}`,
  `(?:(?:que )?(?:pag(?:a|am|ue|uem|ando)|ganh(?:ar|ando))|acima de|a partir de|mais de)(?: (?:mais|acima|de|r|ate|no|minimo))* \\d[\\d ]*${MONEY}*`,
  `(?:r )?\\d[\\d ]*(?: mil)? (?:reais|euros?|dolares?)${MONEY}*`,
  "(?:de |com )?(?:carga horaria de )?\\d{1,2} ?(?:horas?|h)(?: (?:por|ao?) (?:dia|semana)| semanais| diarias)?|\\d{1,2}h",
  "(?:com |e |que |oferecendo |oferecam? |patrocin\\w+ )*(?:patrocinio de )?(?:vistos?|visa)(?: de trabalho| sponsorship| patrocinado)?|(?:com )?(?:relocation|relocacao|realocacao|ajuda de mudanca)",
  "(?:com |e )?(?:inicio|comeco|contratacao) imediat[oa]|(?:com )?(?:bons )?beneficios|(?:com )?(?:vale|plano)s? (?:refeicao|alimentacao|transporte|de saude|odontologico)|(?:com |que oferecam? )?(?:moradia|alojamento|acomodacao|hospedagem)(?: (?:gratis|gratuita|inclusa|incluida))?",
  "(?:exclusivas? |afirmativas? )?para (?:mulheres|homens|negr[oa]s|pessoas? (?:negras?|pretas?|trans|lgbt\\w*|indigenas?|refugiadas?)|lgbt\\w*|indigenas|refugiad[oa]s|aposentad[oa]s|pessoas? com mais de \\d+ anos|maiores de \\d+ anos)",
  "(?:(?:no |do |de |a |o |em )*(?:periodo|turno|horario) (?:da |de |do )?)?(?:noturn[oa]s?|diurn[oa]s?|matutin[oa]s?|vespertin[oa]s?)|(?:(?:no|do|de) (?:periodo|turno) )?(?:a|de|pela|da) (?:noite|manha|tarde)|(?:n?[oa]s? |aos )?(?:fim|fins|final|finais) de semana|(?:em )?escala(?: \\w+)?",
  "(?:em |com )?(?:tempo integral|periodo integral|full time|jornada completa)",
  `(?:sem|que nao (?:exij|exig|pec|ped|precis)\\w*|nao (?:exig|ped|precis|fal)\\w*)(?: (?:de|falar|saber|exigir|ter|precisar de))* ${LANGUAGE}`,
  `(?:com |e )?${LANGUAGE} (?:fluente|nativo|avancado|intermediario|basico|tecnico)|com (?:nivel de )?${LANGUAGE}`,
  "(?:com |sem |que (?:nao )?(?:exij|exig|pec|ped|aceit)\\w* |para (?:quem tem |nivel )?)?(?:(?:ensino|nivel|curso) (?:medio|superior|fundamental|tecnico)|faculdade|diploma|graduacao)(?: completo| completa| incompleto| incompleta| cursando)?",
  "(?:com |que tenham? )(?:muita |bastante |alguma )?experiencia(?: previa| anterior)?|experientes?",
  "(?:para |que (?:aceit|contrat)\\w* )estrangeiros?|concursos?(?: publicos?)?|(?:em )?(?:startups?|multinaciona(?:l|is))",
];

const DAYS = MAX_AGE_OPTIONS.flatMap((o) => (o.value === "any" ? [] : [Number(o.value)]));
/** O menor prazo do formulário que cobre os dias pedidos. */
const ageFor = (days: number) => DAYS.find((d) => d >= days) ?? null;

// ───────────────────────────── Leitura ─────────────────────────────

const EXCLUDING = [["sem", "ser"], ["nao", "quero"], ["que", "nao", "seja"], ["que", "nao", "sejam"], ["sem"], ["exceto"], ["menos"], ["tirando"], ["nem"]];

/** "sem telemarketing", "menos call center": a palavra, ou a expressão conhecida, que vem depois. */
function readUnwanted(p: Phrase): string[] {
  const out: string[] = [];
  p.words.forEach((_, start) => {
    const lead = EXCLUDING.find((list) => list.every((word, k) => p.free(start + k) && p.words[start + k]!.norm === word));
    if (!lead) return;
    let from = start + lead.length;
    while (p.free(from) && (OF_WORDS.has(p.words[from]!.norm) || /^(vagas?|com|ser|em)$/.test(p.words[from]!.norm))) from++;
    let size = 0;
    while (p.words[from + size]?.used === "topic") size++;
    if (!size && p.free(from) && !NOISE.has(p.words[from]!.norm)) size = 1;
    if (!size) return;
    const text = p.words.slice(from, from + size).map((w) => w.raw).join(" ");
    const norm = p.words[from]!.norm;
    out.push(...(UNWANTED.find(([re]) => size === 1 && re.test(norm))?.[1] ?? similarTerms(text).slice(0, 5)));
    p.mark(start, from + size - start, "excluded");
  });
  return out;
}

function readWorkModes(p: Phrase): WorkMode[] {
  const modes = new Set<WorkMode>();
  const add = (...list: WorkMode[]) => void list.forEach((m) => modes.add(m));
  const not = "(?:sem ser|exceto|menos|nao|que nao sejam?) (?:as? |os? )?";
  const remote = "(?:100 |totalmente |full )?(?:remot[oa]s?|remote|home ?office|a distancia|trabalh(?:o|ar) (?:em|de) casa)";
  p.take(`${not}${remote}`, "mode", () => add("ONSITE", "HYBRID"));
  p.take(`${not}presencia(?:l|is)`, "mode", () => add("REMOTE", "HYBRID"));
  p.take("hibrid[oa]s?|semi ?presencia(?:l|is)|hybrid", "mode", () => add("HYBRID"));
  p.take("presencia(?:l|is)(?:mente)?|on ?site", "mode", () => add("ONSITE"));
  p.take(remote, "mode", () => add("REMOTE"));
  return WORK_MODES.filter((m) => modes.has(m));
}

function readAge(p: Phrase): number | null {
  let days: number | null = null;
  const set = (n: number) => void (days = ageFor(n));
  const verb = "(?:publicad[oa]s? |postad[oa]s? |anunciad[oa]s? |abert[oa]s? )?";
  p.take(`${verb}(?:[nd]?[oa]s |ha |em |de )*(?:ultim[oa]s|menos de|ate) (\\d{1,3}|${Object.keys(NUMBERS).join("|")}) (horas?|dias?|semanas?|mes|meses)`, "date", (m) => {
    const n = Number(m[1]) || NUMBERS[m[1]!]!;
    set(/^hora/.test(m[2]!) ? n / 24 : /^dia/.test(m[2]!) ? n : /^semana/.test(m[2]!) ? n * 7 : n * 30);
  });
  p.take(`${verb}(?:de |desde )?(?:hoje|ontem)`, "date", () => set(1));
  p.take(`${verb}(?:[nd]?est[ae]|da|[nd]a ultima) semana`, "date", () => set(7));
  p.take(`${verb}(?:[nd]?este|do|[nd]o ultimo) mes`, "date", () => set(30));
  // Um ano no título ("Trainee 2027") varia demais entre os anúncios para virar filtro.
  p.ignoreDates();
  return days;
}

/** "vagas em inglês": o idioma do anúncio. */
function readLanguages(p: Phrase): string[] {
  const found = new Set<string>();
  p.take(`(?:anuncios?|vagas?|descric(?:ao|oes)|textos?) (?:que estejam |escrit[oa]s? )?em (${LANGUAGE})`, "language", (m) => void found.add(LANGUAGES[m[1]!]!));
  return [...found];
}

/** "para quem fala português": o idioma costuma estar no título ("Portuguese-speaking support") e continua na frase. */
function readSpeakers(p: Phrase): void {
  p.take(`(?:para |de )?(?:(?:quem|pessoas que|que) )?(?:fal(?:a|am|e|em|antes?|o|ando)|fluentes?|nativ[oa]s?|bilingues?)(?: (?:de|em|o|fluentemente))* ${LANGUAGE}(?: (?:fluente|nativo))?`, "speaks");
  for (const w of p.words) if (w.used === "speaks" && LANGUAGES[w.norm]) w.used = "topic";
}

function readLevels(p: Phrase, beginner: boolean): Pick<JobSearch, "contractTypes" | "seniorities"> {
  const contracts = new Set<ContractType>();
  const levels = new Set<Seniority>();
  p.take("recem formad[oa]s?", "level", () => void levels.add("TRAINEE").add("JUNIOR"));
  // Menores de 18: aprendizagem e estágio são as portas de entrada que a lei prevê.
  p.take("(?:para |de )?menor(?:es)? de (?:idade|18|dezoito)(?: anos)?|(?:para )?adolescentes?|(?:com |de |para )?(?:quem tem )?1[4-7] anos", "contract", () => void contracts.add("APPRENTICESHIP").add("INTERNSHIP"));
  for (const [pattern, types] of CONTRACT_WORDS) p.take(pattern, "contract", () => types.forEach((t) => contracts.add(t)));
  for (const [pattern, level] of LEVEL_WORDS) p.take(pattern, "level", () => void levels.add(level));

  const early = [...contracts].filter((c) => LEVEL_OF[c]);
  if (beginner && !early.length) for (const level of ENTRY_LEVELS) levels.add(level);
  // "Estágio ou júnior": o estágio também é um nível, e exigir os dois filtros não acharia nada.
  if (levels.size && early.length) {
    for (const c of early) levels.add(LEVEL_OF[c]!);
    if (early.length === contracts.size) contracts.clear();
  }
  return { contractTypes: CONTRACT_TYPES.filter((c) => contracts.has(c)), seniorities: SENIORITIES.filter((l) => levels.has(l)) };
}

/** Onde, com o que ficou de fora por não caber junto ("Portugal" numa busca por Santos). */
function readWhere(p: Phrase, home: string | null, modes: WorkMode[], excluded: string[]): Pick<JobSearch, "cities" | "countries" | "excludedCountries" | "workModes"> & { unused: string[] } {
  const found = readPlaces(p, home, NOISE);
  const labels = [...found.cities, ...found.places.flatMap((code) => (STATE_CODE.test(code) ? [`Estado de ${placeCodeLabel(code)}`] : []))];
  const places = labels.flatMap((label) => readJobPlace(label) ?? []).slice(0, CITIES_MAX);
  const cities = [...new Set(places.map(jobPlaceLabel))];
  const lands = new Set(places.flatMap((x) => x.country ?? []));
  const countries = found.places.filter((code) => !STATE_CODE.test(code));
  // "No Brasil e no exterior" é qualquer lugar.
  const anywhere = countries.includes("BR") && found.excludedCountries.includes("BR");
  const base = { workModes: modes, unused: [], excludedCountries: anywhere ? excluded : [...new Set([...excluded, ...found.excludedCountries])] };
  if (!cities.length) return { ...base, cities, countries: anywhere ? countries.filter((c) => c !== "BR") : countries };
  // Vaga remota não tem cidade: vale o país dela.
  if (modes.length === 1 && modes[0] === "REMOTE") return { ...base, cities: [], countries: [...new Set([...countries, ...lands])], unused: cities };
  const holds = (code: string) => [...expandScope([code])].some((country) => lands.has(country));
  return {
    ...base,
    cities,
    // Sem isto, as remotas do mundo todo, que não têm cidade, tomariam a lista.
    workModes: modes.length ? modes : ["ONSITE", "HYBRID"],
    countries: modes.includes("REMOTE") ? countries.filter(holds) : [],
    unused: countries.filter((code) => !holds(code)).map(placeCodeLabel),
  };
}

/** O que procurar: nomes de áreas ou palavras do título. */
function readSubject(p: Phrase): Pick<JobSearch, "areas" | "keywords"> {
  const parts = p.leftovers(NOISE).map(shareWords);
  const named = parts.length === 1 ? parts[0]!.map(areasNamed) : [null];
  if (named.every((areas) => areas !== null)) return { areas: AREAS.filter((a) => named.some((areas) => areas.includes(a))), keywords: [] };
  const phrases = parts.reduce((bases, options) => bases.flatMap((base) => options.map((o) => `${base} ${o}`.trim())).slice(0, 30), [""]);
  return { areas: [], keywords: interleave(phrases.filter(Boolean).map(similarTerms)).slice(0, KEYWORDS_MAX) };
}

export function interpretJobs(raw: string, { home = null }: { home?: string | null } = {}): JobInterpretation {
  const p = new Phrase(raw);
  const retag = (from: string, to: string | null) => {
    for (const w of p.words) if (w.used === from) w.used = to;
  };
  p.take("(?:pesquisar?|buscar?|procurar?) (?:por |de )?(?:uma? )?(?:vagas?|empregos?|trabalhos?|oportunidades?)", "noise");
  p.take("(?:n?o |do )?mercado de trabalho", "noise");
  for (const expression of COMPOUNDS) p.take(expression, "topic");
  // Assuntos que, fora de um cargo, falam da própria busca ("vagas com remuneração alta", "para pessoas de Santos").
  p.take("(?:gerentes?|gestor(?:a|as|es)?|analistas?|coordenador(?:a|as|es)?|especialistas?|diretor(?:a|as|es)?|assistentes?|auxiliar(?:es)?|consultor(?:a|as|es)?) de (?:pessoas|remuneracao|pesquisa)", "topic");
  p.words.forEach((w, i) => {
    if (!w.used && NOT_CITIES.test(w.norm) && !(p.words[i + 1]?.norm === "," && /^[a-z]{2}$/.test(p.words[i + 2]?.norm ?? ""))) w.used = "topic";
  });
  readSpeakers(p);
  const languages = readLanguages(p);
  p.take("(?:em |de )?(?:meio (?:periodo|expediente|turno)|part time|tempo parcial)", "part-time");
  p.take("(?:que |para )?(?:(?:aceit(?:a|am|e|em|ando)|contrat(?:a|am|e|em)|abert[oa]s? (?:a|para)) )?brasileir[oa]s", "brazilians");
  let pcd = -1;
  p.take("(?:para )?(?:pessoas? com deficiencia|pcds?)", "pcd", (_, first) => void (pcd = first));
  if (pcd >= 0) Object.assign(p.words[pcd]!, { raw: "PCD", norm: "pcd", used: "topic" });

  const excludedPlaces = readExcludedPlaces(p, { regions: true });
  let beginner = false;
  p.take(BEGINNER, "level", () => void (beginner = true));
  const maxAgeDays = readAge(p);
  for (const pattern of UNSUPPORTED) p.take(pattern, "ignored");
  const modes = readWorkModes(p);
  const excludedKeywords = [...new Set(readUnwanted(p))].slice(0, EXCLUDED_MAX);
  const levels = readLevels(p, beginner);
  const { unused, ...where } = readWhere(p, home, modes, excludedPlaces);

  // De qualquer país, uma vaga remota pode ou não aceitar quem mora no Brasil. Nas demais, os anúncios não dizem.
  const forBrazilians = p.words.some((w) => w.used === "brazilians") && modes.length === 1 && modes[0] === "REMOTE" && !where.countries.length;
  if (forBrazilians) where.countries = ["BR"];
  else retag("brazilians", "ignored");

  const subject = readSubject(p);
  if (p.words.some((w) => w.used === "part-time")) {
    if (subject.areas.length + subject.keywords.length + levels.contractTypes.length + levels.seniorities.length) retag("part-time", "ignored");
    else subject.keywords = ["meio período", "part time", "meio expediente"];
  }
  return { criteria: { ...EMPTY_SEARCH, ...levels, ...where, ...subject, excludedKeywords, languages, maxAgeDays }, ignored: [...p.ignored(), ...unused] };
}
