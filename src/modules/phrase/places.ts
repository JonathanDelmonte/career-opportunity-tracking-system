import { BRAZIL_STATES } from "@/lib/brazil";
import { isRegion } from "@/lib/regions";
import { cityLabel, findCity, isMajorCity, maxPlaceWords } from "@/modules/events/places";
import { countryFromName } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import { OF_WORDS, type Phrase } from "./phrase";

/** Os lugares de uma busca escrita: cidades, estados do Brasil, países e regiões do mundo. */

const PLACE_WORDS = new Set(["em", "no", "na", "nos", "nas", "perto", "proximo", "proxima", "regiao", "cidade", "interior"]);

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
  ["europa|europe|europeus?|europeias?", "EUROPE"],
  ["america latina|latam|america do sul|sul americanos?|latino americanos?", "LATAM"],
  ["america do norte", "NORTH_AMERICA"],
  ["americas", "AMERICAS"],
  ["asia|oceania", "APAC"],
];

const STATE_BY_NAME = new Map(BRAZIL_STATES.map((s) => [normalizeText(s.name), s.code as string]));
const STATE_CODES = new Set(BRAZIL_STATES.map((s) => s.code as string));
/** Siglas que não se confundem com palavras, aceitas também em minúsculas. */
const CLEAR_CODES = new Set(["SP", "RJ", "MG", "RS", "SC", "PR", "DF", "MT", "MS", "BA", "RN", "PB", "PI", "CE", "ES"]);

/** País pelo nome, em qualquer idioma que o Farol conheça. Siglas de duas letras se confundem com palavras. */
const countryNamed = (name: string): string | null => ((name.length >= 4 || /^(eua|usa|uk)$/.test(name)) && !NOT_COUNTRIES.has(name) ? countryFromName(name) : null);

const EXCLUDING = [["exceto"], ["menos"], ["tirando"], ["fora"], ["sem", "ser"], ["que", "nao", "seja"], ["que", "nao", "sejam"]];
const COUNTRY_WORDS_MAX = 4;

/**
 * "menos Estados Unidos e Índia", "fora da Europa": lugares deixados de fora. Vem antes das palavras excluídas.
 * Quem só exclui países um a um (`regions` desligado) mostra a região entre o que ficou fora da busca.
 */
export function readExcludedPlaces(p: Phrase, { regions = false } = {}): string[] {
  const out = new Set<string>();
  const { words } = p;
  const skip = (i: number, pattern: RegExp) => (p.free(i) && pattern.test(words[i]!.norm) ? i + 1 : i);
  /** O nome do lugar que começa aqui. "do Brasil" e "do país" ficam com `readPlaces`. */
  const placeAt = (i: number): { size: number; code: string } | null => {
    for (let size = COUNTRY_WORDS_MAX; size >= 1; size--) {
      if (!Array.from({ length: size }, (_, k) => p.free(i + k)).every(Boolean)) continue;
      const name = words.slice(i, i + size).map((w) => w.norm).join(" ");
      const code = REGIONS.find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(name))?.[1] ?? countryNamed(name);
      if (code) return { size, code };
    }
    return null;
  };
  words.forEach((_, start) => {
    const lead = EXCLUDING.find((list) => list.every((word, k) => p.free(start + k) && words[start + k]!.norm === word));
    if (!lead) return;
    let from = start;
    let at = start + lead.length;
    for (;;) {
      const name = skip(at, /^([nd][oa]s?|em|de|os?|as?)$/);
      const found = placeAt(name);
      if (!found) return;
      const known = !isRegion(found.code) || regions;
      if (known) out.add(found.code);
      p.mark(from, name + found.size - from, known ? "excluded" : "ignored");
      from = name + found.size;
      if (!/^(,|e|ou|nem)$/.test(words[from]?.norm ?? "")) return;
      at = from + 1;
    }
  });
  return [...out];
}

export interface Places {
  /** Como o filtro as escreve: "Juiz de Fora, MG", "Lisboa". */
  cities: string[];
  /** País ("PT"), região ("EUROPE") ou estado do Brasil ("BR-MG"). */
  places: string[];
  excludedCountries: string[];
}

/** `noise`: palavras que só ligam a frase, e que por isso não são o nome de um lugar. */
export function readPlaces(p: Phrase, home: string | null, noise: ReadonlySet<string>): Places {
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
      if (!Array.from({ length: size }, (_, k) => p.free(i + k)).every(Boolean)) continue;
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
      if (size === 1 && noise.has(name)) continue;
      // "na França" é o país; "em Franca", a cidade paulista.
      const isFrance = name === "franca" && (/ç/i.test(slice[0]!.raw) || words[i - 1]?.norm === "na" || words[i - 1]?.norm === "da");
      const country = name === "franca" ? (isFrance ? "FR" : null) : countryNamed(name);
      const found = findCity(name);
      if (country && !(found && found.country !== "BR" && isMajorCity(name) && normalizeText(found.name) !== name)) {
        accept(() => place(country));
        continue;
      }
      if (!found) continue;
      const major = isMajorCity(name) && !COMMON_NAMES.has(name);
      const capitalized = slice.every((w) => /^\p{Lu}/u.test(w.raw) || noise.has(w.norm));
      const ok = COMMON_NAMES.has(name)
        ? before === "in" && NAMED_AFTER_IN.has(name)
        : major || size > 1 || before === "in" || (capitalized && (before === "of" || i > 0));
      if (ok) accept(() => city(cityLabel(found)));
    }
  return out;
}
