/**
 * Quem é a pessoa: nome, cidade, título profissional e resumo, pelo topo do currículo e pela parte
 * "Dados pessoais", se houver.
 */
import { isContact } from "./contacts";
import { fold } from "./dates";
import { cityInAddress, cityOf, isAddress, isJobTitle, isOrganization, isRole, placeOf, tidyJobTitle } from "./shape";

export interface Person {
  fullName: string;
  city: string;
  state: string;
  headline: string;
  summary: string;
}

// ───────────────────────── Nome ─────────────────────────

const NAME_PARTICLES = new Set(["de", "da", "do", "das", "dos", "e", "di", "del", "della", "van", "von", "der", "la", "le", "du"]);

/** "Curriculum Vitae" ou "Currículo de…" no topo é o título do documento, e não o nome de quem o escreveu. */
const DOC_TITLE = /^(?:curriculum(?:\s+vitae)?|curr[íi]culo(?:\s+(?:vitae|profissional|pessoal))?|cv)(?=\s|[-–—:|·]|$)\s*(?:[-–—:|·]|d[aeo](?=\s))?\s*/iu;

/** Dado de cadastro: nem nome, nem título. Só vale no começo da linha, porque "Nascimento" e "Casado" também são sobrenomes. */
const PERSONAL_FACT =
  /^(?:brasileir[oa]|solteir[oa]|casad[oa]|divorciad[oa]|viuv[oa]|uniao estavel|natural de|nascid[oa]|data de nascimento|idade|estado civil|cnh|cpf|rg|disponibilidade|disponivel|\d{1,2} anos(?! [a-z]))(?![a-z])/;
const isPersonalFact = (text: string) => PERSONAL_FACT.test(fold(text).trim());

const wordsOf = (text: string) => text.split(/\s+/);

/** Só letras, até sete palavras, sem contato, cargo, empresa nem dado de cadastro. */
const couldBeName = (text: string) =>
  text.length >= 2 &&
  text.length <= 70 &&
  /^\p{L}[\p{L}'’.-]*(?:\s+\p{L}[\p{L}'’.-]*){0,6}$/u.test(text) &&
  !isContact(text) &&
  !isRole(text) &&
  !isOrganization(text) &&
  !isPersonalFact(text);

/** Como um nome próprio: fora "de", "da" e parecidas, toda palavra começa em maiúscula. */
const isProper = (text: string) => wordsOf(text).every((w) => NAME_PARTICLES.has(w.toLowerCase()) || /^\p{Lu}/u.test(w));
export const isFullName = (text: string) => couldBeName(text) && isProper(text) && wordsOf(text).length >= 2;

/** O nome na linha inteira ou no começo dela: "Ana Exemplo | Analista", "Ana Exemplo, 25 anos", "Ana Exemplo (ela/dela)". */
function nameIn(row: string): string {
  const [piece = ""] = row.split(/\s*[|·•]/);
  // Em "Belo Horizonte, MG", o começo é uma cidade.
  if (placeOf(piece) || isAddress(piece)) return "";
  return [row, row.split(/\s*[|·•,(]|\s[–—-]\s/)[0]!.trim()].find(isFullName) ?? "";
}

function tidyName(text: string): string {
  const t = text.trim();
  if (t !== t.toUpperCase() && t !== t.toLowerCase()) return t;
  return wordsOf(t.toLowerCase())
    .map((w, i) => (i > 0 && NAME_PARTICLES.has(w) ? w : w.replace(/(?:^|[-'’])\p{Ll}/gu, (c) => c.toUpperCase())))
    .join(" ");
}

/** Acha o nome nas linhas e o tira delas. O que vem depois dele na mesma linha continua valendo. */
function takeName(rows: string[], sure: boolean): string {
  const [first = "", second = ""] = rows;
  // Nome em letras grandes, quebrado em duas linhas: "MARINA" em cima de "SOUZA LIMA".
  const broken = sure && [first, second].every((r) => couldBeName(r) && isProper(r)) && wordsOf(first).length === 1 && wordsOf(second).length <= 4;
  if (broken) rows.splice(0, 2, `${first} ${second}`);

  let at = rows.findIndex((row, i) => (sure || i === 0 || isFullName(row)) && nameIn(row));
  // Tudo em minúsculas, ou um nome só.
  if (at === -1 && sure) at = rows.findIndex((row, i) => couldBeName(row) && (i === 0 || (wordsOf(row).length > 1 && /\p{Lu}/u.test(row))));
  if (at === -1) return "";
  const row = rows[at]!;
  const name = nameIn(row) || row;
  rows[at] = row.slice(name.length).replace(/^\s*[|·•,–—-]?\s*/, "");
  return tidyName(name);
}

// ───────────────────────── Rótulos ("Nome: …") ─────────────────────────

type PersonLabel = "name" | "city" | "headline" | "goal";

const LABELS: [RegExp, PersonLabel][] = [
  [/^(?:nome(?: completo)?|(?:full )?name|nombre(?: completo)?)$/, "name"],
  [/^(?:cidade(?: ?[/-] ?(?:estado|uf))?|localidade|localizacao|residencia|city|location|ciudad)$/, "city"],
  [/^(?:(?:cargo|funcao|vaga)(?: (?:pretendid[oa]|desejad[oa]))?|profissao|ocupacao|occupation|desired position)$/, "headline"],
  [/^(?:(?:objetivo|resumo|perfil)(?: profissional)?|sobre(?: mim)?|objective|summary|profile)$/, "goal"],
];

/** "Cidade: Betim" → city. Rótulo que não serve ao perfil ("Estado civil: …") volta com `label` nulo. */
function labelOf(text: string): { label: PersonLabel | null; value: string } | null {
  const m = text.match(/^(\p{L}[\p{L} /()-]{1,30}?)\s*:\s*(.+)$/u);
  if (!m) return null;
  const name = fold(m[1]!).replace(/\s+/g, " ").trim();
  return { label: LABELS.find(([re]) => re.test(name))?.[1] ?? null, value: m[2]!.trim() };
}

// ───────────────────────── Leitura ─────────────────────────

/**
 * `top` são as linhas antes do primeiro título de seção; `details`, as de "Dados pessoais". O que não
 * tem lugar no perfil volta em `rest`. Sem nenhum título (`sure` falso), tudo cai no topo e o arquivo
 * pode nem ser um currículo: aí só vale o que é certo.
 */
export function readPerson(top: string[], details: string[], sure: boolean): Person & { rest: string[] } {
  const out = { fullName: "", city: "", state: "", headline: "", summary: "", rest: [] as string[] };
  const rows = top.map((row) => row.replace(DOC_TITLE, "").trim()).filter(Boolean);
  const about = [...details];

  const labeled = [...rows, ...about].map(labelOf).find((l) => l?.label === "name")?.value;
  if (labeled) out.fullName = tidyName(nameIn(labeled) || labeled);
  else out.fullName = takeName(rows, sure) || (about.some(isFullName) ? takeName(about, false) : "");

  const place = (found: { city: string; state: string } | null): boolean => {
    if (found && !out.city) [out.city, out.state] = [found.city, found.state];
    return Boolean(found);
  };
  const isHeadline = (row: string) => row.length <= 160 && /\p{L}{3}/u.test(row) && !/^\(|[.!?]$/.test(row) && !isPersonalFact(row) && (sure || isJobTitle(row));

  const sort = (row: string, inTop: boolean): void => {
    // Vários dados na mesma linha: "Contagem/MG | Analista | (31) 98888-0000".
    const pieces = row.split(/\s*[|·•]\s*/).filter(Boolean);
    if (pieces.length > 1 && pieces.some((p) => isContact(p) || cityOf(p))) return pieces.forEach((p) => sort(p, inTop));

    const { label, value } = labelOf(row) ?? { label: undefined, value: row };
    if (label === "name") return;
    if (label === "city" && (place(cityOf(value)) || (!/\d/.test(value) && place({ city: value, state: "" })))) return;
    if (label === "goal" && (out.headline || !isJobTitle(value))) return void (out.summary = [out.summary, value].filter(Boolean).join("\n"));
    if ((label === "headline" || label === "goal") && !out.headline) return void (out.headline = tidyJobTitle(value));

    if (isAddress(row)) {
      // A rua não entra no perfil: o endereço continua no que ficou de fora.
      place(cityInAddress(row));
      return void out.rest.push(row);
    }
    if (place(cityOf(row))) return;
    // "Vendedora – Contagem – MG" ou "Centro – Contagem – MG": antes da cidade vem o cargo ou o bairro.
    const [, before = "", city = ""] = row.match(/^(.+?)\s*[–—,|-]\s*([^–—,|-]+?\s*[–—/,-]\s*[A-Z]{2})$/) ?? [];
    if (city && place(cityOf(city))) {
      if (inTop && !out.headline && isRole(before)) out.headline = before;
      else out.rest.push(row);
      return;
    }
    if (isContact(row)) return void place(cityInAddress(row));
    if (inTop && label === undefined && !out.headline && isHeadline(row)) return void (out.headline = row);
    if (inTop && row.length > 160 && !out.summary) return void (out.summary = row);
    out.rest.push(row);
  };
  rows.filter(Boolean).forEach((row) => sort(row, true));
  about.filter(Boolean).forEach((row) => sort(row, false));
  return out;
}
