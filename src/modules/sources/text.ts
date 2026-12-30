import { DEFAULT_TIME_ZONE, parseDateInput, utcParts } from "@/lib/dates";
import { endOfDay, parseLocalInput, zonedTimeToUtc } from "@/lib/timezone";

/**
 * Utilitários de texto para vagas: HTML → texto puro, normalização para comparação e cortes.
 * Nenhum HTML de fonte externa chega à interface: tudo vira texto antes de ser guardado.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  bull: "•",
  middot: "·",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  trade: "™",
  laquo: "«",
  raquo: "»",
  ordm: "º",
  ordf: "ª",
  deg: "°",
  szlig: "ß",
  shy: "",
  zwj: "",
  zwnj: "",
};

/** "&ccedil;", "&Atilde;"...: a letra e o sinal que ela leva. */
const ACCENT = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i;
const ACCENT_MARKS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", uml: "\u0308", cedil: "\u0327", ring: "\u030a" };

/** Decodifica entidades HTML (nomeadas comuns, decimais e hexadecimais). */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      // Caracteres de controle viram espaço.
      if (code < 32 && code !== 10 && code !== 9) return " ";
      try {
        return String.fromCodePoint(code);
      } catch {
        return "";
      }
    }
    const accent = ACCENT.exec(body);
    if (accent) return (accent[1]! + ACCENT_MARKS[accent[2]!.toLowerCase()]!).normalize("NFC");
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

const BLOCK_TAGS = /<\/?(p|div|section|article|header|footer|h[1-6]|ul|ol|table|tr|blockquote|pre|hr)\b[^>]*>/gi;

/**
 * Converte HTML em texto puro legível: parágrafos viram quebras de linha, itens de lista ganham
 * marcador, scripts e estilos são descartados. Aceita HTML escapado (como o do Greenhouse).
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  let s = html;
  // HTML escapado ("&lt;p&gt;") — decodifica antes de remover as marcas.
  if (!/<[a-z!/]/i.test(s) && /&lt;[a-z!/]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style|noscript|template|svg|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/li\s*>/gi, "\n")
    .replace(BLOCK_TAGS, "\n")
    .replace(/<\/?(td|th)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  return tidyText(s);
}

/** Normaliza espaços e quebras de linha (no máximo uma linha em branco seguida). */
export function tidyText(s: string): string {
  return s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f\t\f\v]+/g, " ")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trim())
    .join("\n")
    .replace(/\n(•\s*\n)+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Corta um texto no limite, sem partir palavras, com reticências. */
export function truncate(s: string | null | undefined, max: number): string | null {
  if (!s) return null;
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.8 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Texto de uma linha (títulos, empresas, locais): sem quebras, sem espaços duplicados. */
export function oneLine(s: string | null | undefined, max = 300): string | null {
  if (!s) return null;
  const clean = decodeEntities(s.replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Nome de empresa a partir do trecho do endereço ("minha-empresa" → "Minha Empresa"). */
export function titleFromSlug(slug: string): string {
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Minúsculas, sem acentos e sem pontuação: base para comparações e para a chave de duplicidade. */
export function normalizeText(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A expressão aparece no texto como palavra(s) inteira(s)? Ambos já devem estar normalizados.
 * "java" não casa com "javascript"; "c++" e "c#" são preservados pela normalização.
 */
export function containsPhrase(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const h = ` ${haystack} `;
  return h.includes(` ${needle} `);
}

/**
 * Converte data em segundos/milissegundos Unix ou texto ISO; datas inválidas viram null.
 * Uma data sem hora ("2027-01-15") vale o dia inteiro no horário de quem usa: conta do começo dele ou, num prazo
 * (`lastDay`), até o fim. A meia-noite UTC seria 21h da véspera no Brasil, e a vaga fecharia um dia antes.
 */
export function parseDate(value: unknown, opts: { assumeUtc?: boolean; lastDay?: boolean } = {}): Date | null {
  if (value === null || value === undefined || value === "") return null;
  let d: Date | null;
  if (typeof value === "number") {
    d = new Date(value < 1e12 ? value * 1000 : value);
  } else if (typeof value === "string") {
    const s = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const day = parseDateInput(s);
      d = day && (opts.lastDay ? endOfDay(utcParts(day), DEFAULT_TIME_ZONE) : zonedTimeToUtc(utcParts(day), 0, DEFAULT_TIME_ZONE));
    } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
      // "2026-12-18T17:17:18" (sem fuso): há fontes que publicam em UTC; nas outras, é a hora daqui, e não a do servidor.
      const local = s.replace(" ", "T");
      d = opts.assumeUtc ? new Date(local.replace(/(\.\d{3})\d+$/, "$1") + "Z") : parseLocalInput(local, DEFAULT_TIME_ZONE);
    } else {
      d = new Date(s);
    }
  } else {
    return null;
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  // Datas absurdas (antes de 2000 ou mais de 2 anos à frente) são descartadas.
  const year = d.getUTCFullYear();
  if (year < 2000 || d.getTime() > Date.now() + 2 * 365 * 86_400_000) return null;
  return d;
}

/** Remove parâmetros de rastreamento comuns de uma URL (utm_*, gclid, fbclid...). */
export function stripTracking(url: string): string {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|gclid$|fbclid$|mc_|trk|trackingid$|refid$|lipi$|midtoken$|midsig$|eid$|otptoken$|ssid$)/i.test(key))
        u.searchParams.delete(key);
    }
    u.hash = "";
    return u.toString();
  } catch {
    return url;
  }
}

/** Só aceita URLs http(s) bem formadas. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}
