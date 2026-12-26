import { countryName, fromCountryCode3 } from "@/lib/countries";
import { zonedTimeToUtc } from "@/lib/timezone";
import { xmlBlocks, xmlField } from "@/lib/xml";
import { fetchText } from "../http";
import { countryFromName, parseLocation } from "../location";
import { normalizeText, oneLine } from "../text";
import { SourceError, type FeedReading, type RawPosting } from "../types";
import { UN_STATIONS } from "./un-stations";

/**
 * UN Careers: RSS oficial com todas as vagas abertas do Secretariado da ONU e dos órgãos que usam o mesmo portal
 * (https://careers.un.org/jobfeed?isPage=true). Vêm só os campos da vaga: o texto fica numa página que exige
 * JavaScript. O que falta sai do nível, porque a ONU publica quem pode concorrer a cada um e o que ele pede
 * (docs/adr/0032-vagas-da-onu.md).
 */

const LABEL = "UN Careers";
const FEED = "https://careers.un.org/jobfeed";
/** Prazos e datas vêm no horário de Nova York. */
const ZONE = "America/New_York";

// ───────────────────────────── Lugar ─────────────────────────────

/** Partes de nomes de lugar que ficam em minúsculas ("Rio de Janeiro", "Port-au-Prince"). */
const SMALL_WORDS = new Set(["al", "au", "da", "de", "do", "es", "of"]);
/** "PORT-AU-PRINCE" → "Port-au-Prince". O que já vem com minúsculas fica como está. */
function placeCase(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/\p{L}+/gu, (word, at: number) => (at > 0 && (word.length === 1 || SMALL_WORDS.has(word)) ? word : word[0]!.toUpperCase() + word.slice(1)));
}

/** "BEIRUT" → Beirute, no Líbano; "FO Syria" (escritório de campo) e "USA - Other cities" → só o país. */
function placeOf(station: string | null): Pick<RawPosting, "locationText" | "countryCodes"> {
  const name = station?.replace(/^(HQ|FO)\s+/i, "").replace(/\s+-\s+(local|other cities)$/i, "").trim();
  if (!name || /^other$/i.test(name)) return {};
  const whole = fromCountryCode3(name) ?? countryFromName(name);
  if (whole) return { locationText: countryName(whole), countryCodes: [whole] };
  const found = parseLocation(name).countryCodes;
  const code = UN_STATIONS.get(normalizeText(name.replace(/\(.*\)/, ""))) ?? (found.length === 1 ? found[0] : null);
  const place = placeCase(name.replace(/\s*\(.*\)/, ""));
  return code ? { locationText: `${place}, ${countryName(code)}`, countryCodes: [code] } : { locationText: place };
}

// ───────────────────────────── Nível ─────────────────────────────

/** Anos mínimos de experiência que a ONU publica para cada nível profissional. */
const YEARS: Record<string, number> = { "P-2": 2, "P-3": 5, "P-4": 7, "P-5": 10, "D-1": 15, "D-2": 15 };
const SENIORITY: Record<string, string> = { "P-1": "junior", "P-2": "junior", "P-3": "mid level", "P-4": "senior", "P-5": "senior", "D-1": "director", "D-2": "director" };

interface LevelRule {
  /** Quem pode concorrer, em português. */
  who: string;
  schooling?: string;
  /** Contratação internacional: a ONU trata do visto. Contratação local: a pessoa já precisa poder trabalhar no país. */
  visa?: boolean;
}

function ruleOf(level: string): LevelRule | null {
  switch (level.split("-")[0]) {
    case "I":
      return {
        who: "Estágio sem pagamento: viagem, visto e moradia ficam por conta de quem vai. Vale para quem está no último ano da graduação ou numa pós-graduação, e para quem já terminou uma das duas.",
        schooling: "Ensino superior em andamento",
      };
    case "P":
    case "D":
      return {
        who: `Nível ${level}: a ONU contrata de qualquer país, com curso superior completo${YEARS[level] ? ` e pelo menos ${YEARS[level]} anos de experiência` : ""}.`,
        schooling: "Ensino superior completo",
        visa: true,
      };
    case "FS":
      return { who: `Nível ${level}: a ONU contrata de qualquer país.`, visa: true };
    case "NO":
      return { who: `Nível ${level}: só para quem tem a nacionalidade do país, com curso superior completo.`, schooling: "Ensino superior completo", visa: false };
    case "G":
      return { who: `Nível ${level}: contratação local. Vale qualquer nacionalidade, mas é preciso já poder trabalhar no país.`, schooling: "Ensino médio completo", visa: false };
    default:
      return null;
  }
}

// ───────────────────────────── Uma vaga ─────────────────────────────

/** "Level : P-3 <br> Duty Station : NAIROBI" → campos; os vazios ficam de fora. */
function fieldsOf(description: string): Map<string, string> {
  return new Map(
    description.split("<br>").flatMap((line) => {
      const [, name, value] = /^\s*([^:]+?)\s*:\s*(.*?)\s*$/s.exec(line) ?? [];
      const text = oneLine(value);
      return name && text && text !== "undefined" ? [[name, text] as const] : [];
    }),
  );
}

/** "01/04/2027 23:59:59 PM (New York time)", com o mês na frente. */
function dateOf(value: string | undefined): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(value ?? "");
  if (!m) return null;
  const [month, day, year, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  return zonedTimeToUtc({ year, month, day }, hour * 60 + minute, ZONE);
}

const CONTRACTS: [RegExp, string][] = [
  [/\bintern\b/i, "internship"],
  [/\b(consultant|contractor)\b/i, "contractor"],
  [/\btemporary\b/i, "temporary"],
  [/\bfixed term\b/i, "fixed term"],
];

/** Só para quem já está num cadastro de aprovados da ONU ou já trabalha nela. */
const CLOSED_TYPE = /^recruit from roster/i;
const CLOSED_TITLE = /\b(for internal candidates only|internal candidates only|internally for|staff only)\b/i;

/** Títulos em francês ou espanhol: o anúncio pode estar em qualquer um dos idiomas da ONU. */
const NOT_ENGLISH = /[^\x00-\x7f–—’“”]|\b(consultor|consultora|de|del|des|du|el|et|la|las|les|los|para|pour)\b/i;

/** Uma vaga do RSS; "closed" quando ela não aceita quem está de fora. */
function parseItem(item: string): RawPosting | "closed" | null {
  const [title, url] = [oneLine(xmlField(item, "title")), oneLine(xmlField(item, "link"))];
  const fields = fieldsOf(xmlField(item, "description") ?? "");
  const id = fields.get("Job ID");
  if (!title || !url || !id) return null;
  const type = fields.get("Recruitment Type") ?? "";
  if (CLOSED_TYPE.test(type) || CLOSED_TITLE.test(title)) return "closed";

  const [office, network, level] = ["Department/Office", "Job Network", "Level"].map((name) => fields.get(name));
  // Às vezes a área vem como uma sigla interna ("HST"), que não diz nada a quem lê.
  const family = fields.get("Job Family")?.replace(/^[A-Z]{2,4}$/, "");
  const rule = level ? ruleOf(level) : null;
  const facts = [
    office && `Órgão: ${office}`,
    family && `Área: ${family}${network ? ` (${network})` : ""}`,
    `Número da vaga: ${id}`,
    /^candidate pool/i.test(type) && "É um cadastro de candidatos (Candidate Pool), e não uma vaga certa.",
  ];
  return {
    externalId: id,
    url,
    title,
    company: office && /\b(united nations|un)\b/i.test(office) ? office : ["United Nations", office].filter(Boolean).join(" – "),
    ...placeOf(fields.get("Duty Station") ?? null),
    employmentFields: CONTRACTS.filter(([re]) => re.test(type)).map(([, contract]) => contract),
    seniorityHints: level && SENIORITY[level] ? [SENIORITY[level]] : [],
    schooling: [rule?.schooling],
    visaSponsorship: rule?.visa ?? null,
    description: [rule?.who, facts.filter(Boolean).join("\n"), "Resumo montado pelo Farol com a lista da ONU. As atividades, os requisitos e a candidatura estão na página da vaga."].filter(Boolean).join("\n\n"),
    language: NOT_ENGLISH.test(title) ? null : "en",
    tags: family ? [family] : [],
    postedAt: dateOf(fields.get("Posted Date")),
    expiresAt: dateOf(fields.get("Deadline")),
  };
}

export function parseUn(xml: string): { postings: RawPosting[]; closed: number } {
  const items = xmlBlocks(xml, "item").map(parseItem);
  const postings = items.filter((item): item is RawPosting => item !== null && item !== "closed");
  // A ONU sempre tem vagas abertas: sem nenhuma, a lista mudou de formato, e as guardadas não podem ser encerradas.
  if (!postings.length) throw new SourceError(`${LABEL}: a lista veio sem vagas ou em formato inesperado.`, "invalid_response");
  return { postings, closed: items.filter((item) => item === "closed").length };
}

export async function fetchUn(): Promise<FeedReading> {
  const { text } = await fetchText(FEED, LABEL, { headers: { accept: "application/rss+xml, text/xml" } });
  const { postings, closed } = parseUn(text);
  return {
    postings,
    covered: [{}],
    note: closed ? `Ficaram de fora ${closed} ${closed === 1 ? "vaga que só aceita" : "vagas que só aceitam"} quem já trabalha na ONU ou está nos cadastros de aprovados dela.` : undefined,
  };
}
