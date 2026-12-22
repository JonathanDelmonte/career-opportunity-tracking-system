/**
 * O currículo como ele sai do Farol para a IA: linhas numeradas e sem identificação. Nome, contato,
 * endereço, cidade, nascimento, documentos e links pessoais viram marcadores ([NOME], [LOCAL_1]…),
 * que o código desfaz na volta. As referências (dados de outras pessoas) nem saem.
 */
import { BRAZIL_STATES } from "@/lib/brazil";
import { CPF, EMAIL, PHONE } from "@/modules/ai/privacy";
import { URL_RE, phoneIn } from "../contacts";
import { fold } from "../dates";
import { headingInfo } from "../headings";
import type { Line } from "../lines";
import { cityInAddress, cityOf, isAddress } from "../shape";

/** O que já se sabe da pessoa, pelo perfil e pela leitura feita dentro do Farol. */
export interface KnownPerson {
  names: (string | null | undefined)[];
  cities: (string | null | undefined)[];
  addresses?: (string | null | undefined)[];
  phones?: (string | null | undefined)[];
  birthDate?: Date | null;
}

export interface MaskedResume {
  /** Uma por linha do arquivo, na mesma ordem. Nula: não vai para a IA. */
  rows: (string | null)[];
  /** Troca os marcadores pelo que estava escrito no arquivo. */
  restore: (text: string) => string;
}

type Mark = "NOME" | "LOCAL" | "LINK" | "EMAIL" | "TELEFONE" | "DADO";
/** Só estes podem fazer parte de um nome de empresa, curso ou projeto. Os outros somem na volta. */
const REVERSIBLE = new Set<Mark>(["NOME", "LOCAL", "LINK"]);
const MARK = /\[(?:NOME|LOCAL|LINK|EMAIL|TELEFONE|DADO)(?:_\d+)?\]/g;

/** O topo do currículo, antes do primeiro título: é onde ficam os dados de cadastro. */
const TOP_LINES = 15;

const PARTICLES = ["de", "da", "do", "das", "dos", "e", "di", "del", "della", "van", "von"];

const VARIANTS: Record<string, string> = { a: "aáàâãä", e: "eéèêë", i: "iíìîï", o: "oóòôõö", u: "uúùûü", c: "cç", n: "nñ" };
/** "João" também acha "JOAO". */
const loose = (word: string): string =>
  [...fold(word)].map((ch) => (VARIANTS[ch] ? `[${VARIANTS[ch]}]` : ch.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"))).join("");
const whole = (pattern: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu");

/** "Ana Beatriz de Souza" também aparece como "Ana Souza" e "Ana B. Souza". */
function namePattern(name: string): RegExp | null {
  const words = name.trim().split(/\s+/).filter((w) => /\p{L}{2}/u.test(w) && !PARTICLES.includes(w.toLowerCase()));
  const [first, ...others] = words.map(loose);
  if (!first) return null;
  if (!others.length) return first.length >= 3 ? whole(first) : null;
  const small = `(?:${PARTICLES.join("|")}|\\p{L}\\.?)`;
  const other = `(?:${others.join("|")})`;
  return whole(`${first}(?:\\s+${small})*\\s+${other}(?:\\s+(?:${small}\\s+)*${other})*`);
}

const STATES = BRAZIL_STATES.flatMap((s) => [s.code.toLowerCase(), loose(s.name)]).join("|");
const STATE_NAMES = whole(`(?:estado d[eoa]s? )?(?:${BRAZIL_STATES.map((s) => loose(s.name)).join("|")})`);
const STATE_CODES = new Set<string>(BRAZIL_STATES.map((s) => s.code));
const cityPattern = (city: string) => whole(`${city.trim().split(/\s+/).map(loose).join("\\s+")}(?:\\s*[,/–-]\\s*(?:${STATES})(?:\\s*[,/–-]\\s*bra[sz]il)?)?`);

/** "Estado civil: solteiro", "Nascimento: 10/05/2000", "RG 12.345.678". */
const LABELED_FACT =
  /^(?:nacionalidade|naturalidade|estado civil|(?:data de )?nascimento|idade|sexo|genero|filiacao|nome d[ao] (?:pai|mae)|pai|mae|endereco|bairro|cidade|cep|religiao|raca|cor|date of birth|birth ?date|nationality|marital status|age|gender|address)\s*[:–-]|^(?:data de )?nascimento\s+(?:em\s+)?\d|^(?:cpf|rg|cnh|ctps|pis|passaporte|passport|identidade|titulo de eleitor|reservista)(?![a-z]).*(?:\d|:)|^cnh(?: categoria)? [a-e]{1,2}$/;
/** O dado sozinho, sem rótulo: "Brasileira", "27 anos". */
const BARE_FACT =
  /^(?:brasileir[oa](?: nat[oa])?|natural de .+|(?:dupla )?(?:cidadania|nacionalidade).*|solteir[oa]|casad[oa]|divorciad[oa]|viuv[oa]|separad[oa]|uniao estavel|single|married|divorced|masculino|feminino|nascid[oa] .*\d.*|born .*\d.*|\d{1,2} (?:anos(?: de idade)?|years old)|pcd|pessoa com deficiencia)\.?$/;
const isFact = (text: string): boolean => {
  const f = fold(text).trim();
  return LABELED_FACT.test(f) || BARE_FACT.test(f);
};

/** "Endereço: Av. …, 1500, ap. 302, Eldorado": o rótulo vale até o próximo separador forte. */
const LABELED_ADDRESS = /^(?:endereco|residencia|address|dirección|direccion)(?: residencial)?\s*[:–-]/;

const POSTAL_CODE = /(?<!\d)\d{2}\.?\d{3}-\d{3}(?!\d)/g;

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "07/03/1998", "1998-03-07" e "7 de março de 1998". */
function birthPatterns(d: Date): RegExp[] {
  const [y, m, day] = [String(d.getUTCFullYear()), d.getUTCMonth() + 1, d.getUTCDate()];
  const written = new RegExp(`(?<!\\d)0?${day}º?\\s+(?:de\\s+)?${loose(MONTHS[m - 1]!)}\\s+(?:de\\s+)?${y}(?!\\d)`, "giu");
  return [written, new RegExp(`(?<!\\d)0?${day}\\s*[/.-]\\s*0?${m}\\s*[/.-]\\s*(?:${y}|${y.slice(2)})(?!\\d)`, "g"), new RegExp(`(?<!\\d)${y}-0?${m}-0?${day}(?!\\d)`, "g")];
}

/** Aplica `fn` a cada parte, mantendo os separadores. */
const mapParts = (text: string, separators: RegExp, fn: (part: string) => string): string =>
  text
    .split(separators)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join("");

export function maskResume(lines: Line[], person: KnownPerson): MaskedResume {
  const tokens = new Map<string, string>();
  const originals = new Map<string, string>();
  const counts = new Map<Mark, number>();
  const hide = (mark: Mark, original: string): string => {
    if (!REVERSIBLE.has(mark)) return `[${mark}]`;
    const key = `${mark}:${original}`;
    let token = tokens.get(key);
    if (!token) {
      const n = (counts.get(mark) ?? 0) + 1;
      counts.set(mark, n);
      token = `[${mark}_${n}]`;
      tokens.set(key, token);
      originals.set(token, original);
    }
    return token;
  };

  const written = (list: (string | null | undefined)[] | undefined, min: number) =>
    [...new Set((list ?? []).map((v) => v?.trim() ?? "").filter((v) => v.length >= min))].sort((a, b) => b.length - a.length);
  const names = written(person.names, 3).flatMap((n) => namePattern(n) ?? []);
  const nameWords = written(person.names, 3).flatMap((n) => fold(n).split(/\s+/)).filter((w) => w.length >= 4);
  const nameTokens = nameWords.length ? new RegExp(`[^\\s|,;()\\[\\]]*(?:${[...new Set(nameWords)].map(loose).join("|")})[^\\s|,;()\\[\\]]*`, "giu") : null;
  const cities = written(person.cities, 3).map(cityPattern);
  const addresses = written(person.addresses, 6).map((a) => whole(a.split(/\s+/).map(loose).join("\\s+")));
  const phones = new Set(written(person.phones, 8).map((p) => p.replace(/\D/g, "")));
  const births = person.birthDate ? birthPatterns(person.birthDate) : [];

  const maskRow = (text: string, isTop: boolean): string => {
    let out = mapParts(text, /(\s*[|·•;\t]\s*|\s{2,})/, (piece) =>
      LABELED_ADDRESS.test(fold(piece).trim()) || (isAddress(piece) && (isTop || /\d/.test(piece))) ? "[DADO]" : piece,
    );
    for (const re of [...addresses, ...births]) out = out.replace(re, "[DADO]");
    out = out.replace(EMAIL, "[EMAIL]").replace(CPF, "[DADO]").replace(POSTAL_CODE, "[DADO]");
    out = out.replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 10 || phones.has(m.replace(/\D/g, "")) ? "[TELEFONE]" : m));
    if (isTop) out = mapParts(out, /(\s*[|·•;,]\s*)/, (piece) => (phoneIn(piece) ? "[TELEFONE]" : piece));
    out = out.replace(new RegExp(URL_RE.source, "gi"), (url) => {
      const flat = fold(url).replace(/[^a-z0-9]/g, "");
      // "Booking.com" e "Socket.io" são nomes; com caminho, "www" ou o nome da pessoa, é um endereço.
      return isTop || /^https?:|^www\.|\//i.test(url) || nameWords.some((w) => flat.includes(w)) ? hide("LINK", url) : url;
    });
    for (const re of names) out = out.replace(re, (m) => hide("NOME", m));
    if (isTop)
      out = mapParts(out, /(\s*[|·•;]\s*|\s+[–—]\s+)/, (piece) => {
        if (cityOf(piece)) return hide("LOCAL", piece);
        return cityInAddress(piece) ? "[DADO]" : piece;
      });
    if (isTop) {
      // No topo, o usuário de uma rede ("in/marinalima") ou o primeiro nome sozinho também identificam.
      if (nameTokens) out = out.replace(nameTokens, (m) => hide("NOME", m));
      out = out.replace(STATE_NAMES, (m) => hide("LOCAL", m));
      out = mapParts(out, /(\s*[|·•;,/()]\s*|\s+[–—-]\s+)/, (piece) => (STATE_CODES.has(piece.trim()) ? hide("LOCAL", piece.trim()) : piece));
    }
    for (const re of cities) out = out.replace(re, (m) => (isTop || /^\p{Lu}/u.test(m) ? hide("LOCAL", m) : m));
    return mapParts(out, /(\s*[|·•;,]\s*|\s+[–—]\s+)/, (piece) => (isFact(piece) ? "[DADO]" : piece));
  };

  let section: { isTop: boolean; isAboutOthers: boolean } = { isTop: true, isAboutOthers: false };
  let isHeaded = false;
  const rows = lines.map((line, i) => {
    const heading = headingInfo(line);
    if (heading) {
      isHeaded = true;
      section = { isTop: heading.key === "personal", isAboutOthers: heading.key === "ignored" && /referenc/.test(fold(line.text)) };
    }
    if (section.isAboutOthers) return null;
    const row = maskRow(line.text, section.isTop && (isHeaded || i < TOP_LINES));
    // Só marcadores e separadores: não há o que ler.
    return /[\p{L}\p{N}]/u.test(row.replace(MARK, "")) ? row : null;
  });

  const restore = (text: string) =>
    text
      .replace(MARK, (token) => originals.get(token) ?? "")
      .replace(/\s{2,}/g, " ")
      .trim();
  return { rows, restore };
}
