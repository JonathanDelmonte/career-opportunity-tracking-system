import { BRAZIL_STATES } from "@/lib/brazil";
import { isValidDateParts, type DateParts } from "@/lib/dates";
import { addDays, zonedParts } from "@/lib/timezone";
import { countryFromName } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import type { EventFormat } from "@/generated/prisma/enums";
import { cleanCategories, type EventCategory } from "./categories";
import { EMPTY_CRITERIA, narrowPlaces, type EventCriteria } from "./criteria";
import { dayIso } from "./normalize";
import { cityLabel, findCity, isMajorCity, maxPlaceWords } from "./places";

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

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const NUMBERS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, sessenta: 60, noventa: 90 };
const WEEKDAYS: Record<string, number> = { segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 };
const LANGUAGES: Record<string, string> = { ingles: "en", portugues: "pt", espanhol: "es", frances: "fr", italiano: "it", alemao: "de" };

const PLACE_WORDS = new Set(["em", "no", "na", "nos", "nas", "perto", "proximo", "proxima", "regiao", "cidade", "interior"]);
const OF_WORDS = new Set(["de", "do", "da", "dos", "das"]);

/** Municípios com nome de palavra comum: só valem com o estado ao lado ou, os marcados, depois de "em". */
const COMMON_NAMES = new Set(
  ("saude planalto progresso esperanca alegria luz gloria areia central floresta cachoeira independencia liberdade harmonia oriente colinas triunfo prata ouro " +
    "diamante cristal pedra jardim flores jacinto feliz bonito formosa fartura fortuna graca paraiso pilar alianca uniao concordia aurora horizonte panorama estrela " +
    "riqueza tesouro maravilha conquista corrente eldorado mirante montanha colina cascavel conceicao amparo socorro trindade princesa castelo barao conde capitao bandeira " +
    "peixe pescador passagem mata lagoa laguna brejo serra santos marco sales farol natal vitoria palmas franca saude central capela batalha messias roteiro").split(" "),
);
const NAMED_AFTER_IN = new Set(["natal", "vitoria", "palmas", "franca", "santos", "serra", "cascavel", "laguna", "concordia", "bonito", "eldorado"]);
/** Nomes de países em outros idiomas que são palavras comuns em português. */
const NOT_COUNTRIES = new Set(["ira", "mali", "jersey", "america", "man", "georgias", "togo", "nova", "santa"]);

const MACRO_REGIONS: [RegExp, string[]][] = [
  [/ (?:regiao )?nordeste(?= )/, ["AL", "BA", "CE", "MA", "PB", "PE", "PI", "RN", "SE"]],
  [/ (?:regiao )?sudeste(?= )/, ["ES", "MG", "RJ", "SP"]],
  [/ (?:regiao )?centro oeste(?= )/, ["DF", "GO", "MS", "MT"]],
  [/ (?:regiao sul|sul d[eo] (?:brasil|pais))(?= )/, ["PR", "RS", "SC"]],
  [/ (?:regiao norte|norte d[eo] (?:brasil|pais))(?= )/, ["AC", "AM", "AP", "PA", "RO", "RR", "TO"]],
];

const REGIONS: [string, string][] = [
  ["uniao europeia", "EU"],
  ["europa|europeus?|europeias?", "EUROPE"],
  ["america latina|latam|america do sul|sul americanos?|latino americanos?", "LATAM"],
  ["america do norte", "NORTH_AMERICA"],
  ["americas", "AMERICAS"],
  ["asia|oceania", "APAC"],
];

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
const NOISE = new Set(
  ("a o as os um uma uns umas de da do das dos em no na nos nas ao aos para pra pro por pelo pela pelos pelas com sobre entre que qual quais onde quando como se me meu minha meus minhas eu nos mim " +
    "seja sejam ser sao esta estao estou vai vao ter tem tenha tenham haja havera ha houver existe existem rolar rolando rola acontecer acontece acontecem acontecendo ira irao " +
    "quero queria gostaria preciso procuro procurar procure procurando pesquisar pesquise pesquisa buscar busque busco busca encontrar encontre achar ache mostre mostrar mostra listar liste lista ver veja quais participar ir " +
    "evento eventos encontro encontros todo todos toda todas tudo algum alguma alguns algumas qualquer area areas tema temas assunto assuntos ramo setor voltado voltada voltados voltadas relacionado relacionados relacionada relacionadas ligados ligado " +
    "aberto abertos aberta abertas disponivel disponiveis proximo proximos proxima proximas futuro futuros novo novos nova novas melhor melhores bom bons boa boas grande grandes principal principais interessante interessantes legal legais importante importantes " +
    "perto regiao cidade cidades estado estados pais paises lugar interior dia dias data datas mes meses semana semanas ano anos favor aqui ja ainda tambem mais muito so somente apenas cujo cuja area internacional nacional profissional profissionais presencialmente comecando inicio final tipo tipos " +
    "event events in on at the of for next upcoming about and").split(" "),
);
/** "pesquisa" e "legal" só são ruído no começo da frase ("pesquisa eventos de..."). */
const TOPIC_WHEN_LATE = new Set(["pesquisa", "legal"]);

// ───────────────────────────── Frase ─────────────────────────────

interface Word {
  raw: string;
  norm: string;
  /** Palavra já entendida: o que ela virou. */
  used: string | null;
}

const GAP = "¦";

class Phrase {
  words: Word[];

  constructor(raw: string) {
    const text = raw
      .slice(0, 300)
      .replace(/&/g, " e ")
      // Datas em números: 10/03, 10/03/2027, 2027-03-10
      .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => ` dt${Number(d)}x${Number(m)}x${y} `)
      .replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (_, d, m, y) => ` dt${Number(d)}x${Number(m)}x${y ? (y.length === 2 ? `20${y}` : y) : 0} `)
      .replace(/\b(\d{1,2})\s?[-–]\s?(\d{1,2})(?=\s+de\s)/g, "$1 a $2");
    this.words = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}+#]*(?:[-'’.][\p{L}\p{N}+#]+)*|[,;()/|]/gu)].map(([w]) => (/^[,;()/|]$/.test(w) ? { raw: ",", norm: ",", used: null } : { raw: w, norm: normalizeText(w), used: null }));
    this.joinDates();
  }

  /** "10 de março de 2027" e "março" viram uma palavra só, com o dia e o mês já lidos. */
  private joinDates(): void {
    const out: Word[] = [];
    const year = (i: number): [number, number] => {
      const at = (j: number) => (/^20\d{2}$/.test(this.words[j]?.norm ?? "") ? Number(this.words[j]!.norm) : 0);
      const skip = /^(de|do|em|,)$/.test(this.words[i]?.norm ?? "") ? 1 : 0;
      return at(i + skip) ? [at(i + skip), skip + 1] : [0, 0];
    };
    const push = (from: number, count: number, norm: string) => out.push({ raw: this.words.slice(from, from + count).map((w) => w.raw).join(" "), norm, used: null });
    for (let i = 0; i < this.words.length; ) {
      const [w, next, after] = [this.words[i]!.norm, this.words[i + 1]?.norm, this.words[i + 2]?.norm];
      const day = /^(\d{1,2})[oº]?$/.exec(w)?.[1] ?? (w === "primeiro" ? "1" : null);
      const monthOf = (name: string | undefined) => (name ? Math.max(MONTHS.indexOf(name), MONTHS_SHORT.indexOf(name)) + 1 : 0);
      if (day && Number(day) >= 1 && Number(day) <= 31 && next === "de" && monthOf(after)) {
        const [y, used] = year(i + 3);
        push(i, 3 + used, `dt${Number(day)}x${monthOf(after)}x${y}`);
        i += 3 + used;
      } else if (MONTHS.includes(w)) {
        const [y, used] = year(i + 1);
        push(i, 1 + used, `mt${MONTHS.indexOf(w) + 1}x${y}`);
        i += 1 + used;
      } else if (/^20\d{2}$/.test(w)) {
        push(i, 1, `yr${w}`);
        i += 1;
      } else out.push(this.words[i++]!);
    }
    // "de 10 a 12 de março": o primeiro dia herda o mês do segundo.
    for (let i = 0; i + 2 < out.length; i++) {
      const end = /^dt\d+x(\d+x\d+)$/.exec(out[i + 2]!.norm);
      if (end && /^\d{1,2}$/.test(out[i]!.norm) && /^(a|e|ate|ao)$/.test(out[i + 1]!.norm)) out[i]!.norm = `dt${Number(out[i]!.norm)}x${end[1]}`;
    }
    this.words = out;
  }

  private joined(): { text: string; starts: number[] } {
    let text = " ";
    const starts: number[] = [];
    for (const w of this.words) {
      starts.push(text.length);
      text += `${w.used ? GAP : w.norm} `;
    }
    return { text, starts };
  }

  /** Procura um padrão (com um espaço de cada lado) e marca as palavras dele como entendidas. */
  take(pattern: RegExp | string, tag: string, accept: (m: RegExpExecArray, first: number) => boolean | void = () => true): void {
    const { text, starts } = this.joined();
    const re = typeof pattern === "string" ? new RegExp(` (?:${pattern})(?= )`, "g") : new RegExp(pattern.source, "g");
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const [from, to] = [m.index + 1, m.index + m[0].length];
      const first = starts.findIndex((s) => s >= from);
      if (first < 0 || accept(m, first) === false) {
        re.lastIndex = m.index + 1;
        continue;
      }
      this.words.forEach((w, i) => {
        if (starts[i]! >= from && starts[i]! < to && w.norm !== ",") w.used = tag;
      });
    }
  }

  mark(from: number, count: number, tag: string): void {
    for (let i = from; i < from + count; i++) if (this.words[i]) this.words[i]!.used = tag;
  }
}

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

// ───────────────────────────── Lugares ─────────────────────────────

const STATE_BY_NAME = new Map(BRAZIL_STATES.map((s) => [normalizeText(s.name), s.code as string]));
const STATE_CODES = new Set(BRAZIL_STATES.map((s) => s.code as string));
/** Siglas que não se confundem com palavras, aceitas também em minúsculas. */
const CLEAR_CODES = new Set(["SP", "RJ", "MG", "RS", "SC", "PR", "DF", "MT", "MS", "BA", "RN", "PB", "PI", "CE", "ES"]);

interface Places {
  cities: string[];
  places: string[];
  excludedCountries: string[];
}

function readPlaces(p: Phrase, home: string | null): Places {
  const out: Places = { cities: [], places: [], excludedCountries: [] };
  const place = (code: string) => out.places.includes(code) || out.places.push(code);
  const city = (label: string) => out.cities.includes(label) || out.cities.push(label);
  const abroad = () => out.excludedCountries.includes("BR") || out.excludedCountries.push("BR");

  p.take("(?:fora do (?:brasil|pais)|(?:n?o )?exterior|(?:n?o )?estrangeiro|internacionais)", "abroad", () => void abroad());
  p.take("(?:nacionais|(?:em )?todo o (?:brasil|pais)|(?:n?o )?brasil (?:inteiro|todo))", "place", () => void place("BR"));
  p.take("(?:n?a )?minha (?:cidade|regiao)|perto d[ea] (?:mim|casa)|aqui perto|perto daqui", "place", () => {
    if (!home) return false;
    city(home);
  });
  for (const [re, states] of MACRO_REGIONS) p.take(re, "place", () => states.forEach((s) => place(`BR-${s}`)));
  for (const [pattern, code] of REGIONS) p.take(`(?:tod[ao] [ao] )?(?:${pattern})`, "place", () => void place(code));
  // "Estado de São Paulo" e "interior do Rio": o estado, não a capital.
  p.take(`(?:estado|interior)(?: de| do| da)? (${[...STATE_BY_NAME.keys()].join("|")}|rio|minas)`, "place", (m) => void place(`BR-${m[1] === "rio" ? "RJ" : m[1] === "minas" ? "MG" : STATE_BY_NAME.get(m[1]!)}`));
  p.take("interior paulista", "place", () => void place("BR-SP"));

  const { words } = p;
  const free = (i: number) => words[i] !== undefined && !words[i]!.used && words[i]!.norm !== ",";
  const stateCode = (i: number): string | null => {
    const raw = words[i] && !words[i]!.used ? words[i]!.raw : "";
    const code = raw.toUpperCase();
    return STATE_CODES.has(code) && (raw === code || CLEAR_CODES.has(code)) ? code : null;
  };
  /** O que vem antes: preposição de lugar, "de" ou outro lugar da mesma lista ("em Santos e Campinas"). */
  const lead = (i: number): "in" | "of" | null => {
    let j = i - 1;
    while (j >= 0 && /^(,|e|ou)$/.test(words[j]!.norm)) j--;
    if (j < i - 1 && words[j]?.used === "place") return "in";
    const prev = words[i - 1];
    if (!prev || prev.used) return null;
    return PLACE_WORDS.has(prev.norm) ? "in" : OF_WORDS.has(prev.norm) ? (PLACE_WORDS.has(words[i - 2]?.norm ?? "") ? "in" : "of") : null;
  };

  for (let size = Math.min(maxPlaceWords(), words.length); size >= 1; size--)
    for (let i = 0; i + size <= words.length; i++) {
      if (!Array.from({ length: size }, (_, k) => free(i + k)).every(Boolean)) continue;
      const slice = words.slice(i, i + size);
      const name = slice.map((w) => w.norm).join(" ");
      const before = lead(i);
      const accept = (add: () => void, extra = 0) => {
        add();
        p.mark(i, size + extra, "place");
      };

      // Cidade com o estado ao lado: "Juiz de Fora, MG", "Juiz de Fora/MG"
      const gap = words[i + size]?.norm === "," ? 1 : 0;
      const code = stateCode(i + size + gap);
      if (code) {
        const inState = findCity(name, { country: "BR", region: code });
        if (inState?.region === code) {
          accept(() => city(cityLabel(inState)), gap + 1);
          continue;
        }
      }
      const state = STATE_BY_NAME.get(name);
      const isPara = name === "para";
      if (state && state !== "SP" && state !== "RJ" && (!isPara || (/^pará$/i.test(slice[0]!.raw) && before))) {
        accept(() => place(`BR-${state}`));
        continue;
      }
      if (name === "minas" && before) {
        accept(() => place("BR-MG"));
        continue;
      }
      if (size === 1 && before === "in" && stateCode(i)) {
        accept(() => place(`BR-${stateCode(i)}`));
        continue;
      }
      if (size === 1 && NOISE.has(name)) continue;
      // "na França" é o país; "em Franca", a cidade paulista.
      const isFrance = name === "franca" && (/ç/i.test(slice[0]!.raw) || words[i - 1]?.norm === "na" || words[i - 1]?.norm === "da");
      const country = name === "franca" ? (isFrance ? "FR" : null) : name.length >= 4 || /^(eua|usa|uk)$/.test(name) ? (NOT_COUNTRIES.has(name) ? null : countryFromName(name)) : null;
      const found = findCity(name);
      if (country && !(found && found.country !== "BR" && isMajorCity(name) && normalizeText(found.name) !== name)) {
        accept(() => place(country));
        continue;
      }
      if (!found) continue;
      const major = isMajorCity(name) && !COMMON_NAMES.has(name);
      const capitalized = slice.every((w) => /^\p{Lu}/u.test(w.raw) || NOISE.has(w.norm));
      const ok = COMMON_NAMES.has(name)
        ? before === "in" && NAMED_AFTER_IN.has(name)
        : major || size > 1 || before === "in" || (capitalized && (before === "of" || i > 0));
      if (ok) accept(() => city(cityLabel(found)));
    }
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

/**
 * O que sobrou da frase. Palavras seguidas formam uma expressão; "e", "ou" e a vírgula separam
 * alternativas; e partes separadas por algo já entendido se somam ("hackathon ... para mulheres").
 */
function readKeywords(p: Phrase): string[] {
  const segments: string[][][] = [];
  let segment: string[][] = [];
  let current: string[] = [];
  const closePhrase = () => {
    if (current.length) segment.push(current);
    current = [];
  };
  const closeSegment = () => {
    closePhrase();
    if (segment.length) segments.push(segment);
    segment = [];
  };
  let content = false;
  p.words.forEach((w, i) => {
    if (w.used) return closeSegment();
    if (w.norm === "," || w.norm === "e" || w.norm === "ou") return closePhrase();
    const late = TOPIC_WHEN_LATE.has(w.norm) && content;
    if (NOISE.has(w.norm) && !late) {
      // Dentro de uma expressão, "de" fica: "banco de dados".
      const next = p.words[i + 1];
      if (current.length && OF_WORDS.has(w.norm) && next && !next.used && next.norm !== "," && !NOISE.has(next.norm)) current.push(w.raw);
      if (/^eventos?$/.test(w.norm)) content = true;
      return;
    }
    if (/^\d+$/.test(w.norm) || w.norm.length < 2) return;
    content = true;
    current.push(w.raw);
  });
  closeSegment();
  if (!segments.length) return [];

  let phrases: string[] = [""];
  for (const seg of segments) {
    const options = seg.map((words) => words.join(" ")).flatMap(expand);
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
  for (const w of p.words) if (!w.used && /^(dt\d+x\d+x\d+|mt\d+x\d+|yr\d+)$/.test(w.norm)) w.used = "ignored";

  p.take("(?:totalmente |100 )?(?:gratis|gratuit[oa]s?|de graca|sem custos?|free|entrada franca|entrada livre|0800)", "free", () => void (criteria.freeOnly = true));
  // O que o Farol não filtra: melhor dizer do que devolver uma lista vazia.
  p.take("pagos?|pagas?|(?:de|pela|a) (?:manha|tarde|noite)|com certificados?|certificados?|inscricoes abertas|com vagas", "ignored");

  const languages = new Set<string>();
  p.take("(?:em|na lingua|lingua|falados? em) (ingles|portugues|espanhol|frances|italiano|alemao)", "language", (m) => void languages.add(LANGUAGES[m[1]!]!));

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

  p.take("(?:sem|exceto|menos|que nao sejam?|tirando) (?!ser |nada )([a-z0-9+#]+)", "excluded", (m) => {
    if (NOISE.has(m[1]!) || /^(dt|mt|yr)\d/.test(m[1]!)) return false;
    criteria.excludedKeywords = [...criteria.excludedKeywords, m[1]!];
  });

  // Assuntos de várias palavras saem antes: "engenharia de dados" não é engenharia, nem "educação financeira", educação.
  const categories = new Set<EventCategory>();
  for (const source of TOPICS.map(([re]) => re.source.replace(/\\b/g, "")).filter((s) => s.includes(" "))) p.take(source, "topic");
  const topics = p.words.filter((w) => w.used === "topic");
  const place = readPlaces(p, ctx.home ?? null);
  for (const [pattern, codes] of CATEGORY_WORDS) p.take(pattern, "category", () => codes.forEach((c) => categories.add(c)));
  for (const w of topics) w.used = null;

  Object.assign(criteria, place);
  if (alsoOnline && (place.cities.length || place.places.length) && formats.size === 1) formats.add("ONSITE");
  criteria.categories = cleanCategories([...categories]);
  criteria.formats = (["ONSITE", "ONLINE", "HYBRID"] as const).filter((f) => formats.has(f));
  criteria.languages = [...languages];
  criteria.keywords = readKeywords(p);

  const ignored: string[] = [];
  p.words.forEach((w, i) => {
    if (w.used !== "ignored") return;
    if (p.words[i - 1]?.used === "ignored" && ignored.length) ignored[ignored.length - 1] += ` ${w.raw}`;
    else ignored.push(w.raw);
  });
  return { criteria: narrowPlaces(criteria), ignored };
}
