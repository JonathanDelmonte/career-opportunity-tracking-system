/**
 * Busca de países em português: aceita nome ("Brasil"), nacionalidade ("brasileiro", "brasileira"),
 * apelido ("EUA", "Holanda"), sigla ("BR") e nome em inglês ("Germany"), com ou sem acentos.
 * Tabelas estáticas, como em locale-names.ts: mesmo resultado no servidor e no navegador.
 */
import { COUNTRY_NAMES } from "./locale-names";
import { COUNTRY_CODES, countryName } from "./countries";
import { normalizeText } from "./utils";

/** Nacionalidade no feminino ("nacionalidade brasileira"). Territórios sem forma consagrada ficam de fora. */
const NATIONALITY: Record<string, string> = {
  AD: "Andorrana", AE: "Emiradense", AF: "Afegã", AG: "Antiguana", AL: "Albanesa", AM: "Armênia", AO: "Angolana",
  AR: "Argentina", AT: "Austríaca", AU: "Australiana", AW: "Arubana", AZ: "Azerbaijana", BA: "Bósnia", BB: "Barbadiana",
  BD: "Bengalesa", BE: "Belga", BF: "Burquinense", BG: "Búlgara", BH: "Bareinita", BI: "Burundinesa", BJ: "Beninense",
  BM: "Bermudense", BN: "Bruneana", BO: "Boliviana", BR: "Brasileira", BS: "Bahamense", BT: "Butanesa", BW: "Botsuanesa",
  BY: "Bielorrussa", BZ: "Belizenha", CA: "Canadense", CD: "Congolesa", CF: "Centro-africana", CG: "Congolesa", CH: "Suíça",
  CI: "Marfinense", CL: "Chilena", CM: "Camaronesa", CN: "Chinesa", CO: "Colombiana", CR: "Costa-riquenha", CU: "Cubana",
  CV: "Cabo-verdiana", CY: "Cipriota", CZ: "Tcheca", DE: "Alemã", DJ: "Djibutiana", DK: "Dinamarquesa", DM: "Dominiquense",
  DO: "Dominicana", DZ: "Argelina", EC: "Equatoriana", EE: "Estoniana", EG: "Egípcia", EH: "Saaraui", ER: "Eritreia",
  ES: "Espanhola", ET: "Etíope", FI: "Finlandesa", FJ: "Fijiana", FM: "Micronésia", FO: "Feroesa", FR: "Francesa",
  GA: "Gabonesa", GB: "Britânica", GD: "Granadina", GE: "Georgiana", GH: "Ganesa", GI: "Gibraltarina", GL: "Groenlandesa",
  GM: "Gambiana", GN: "Guineana", GQ: "Guinéu-equatoriana", GR: "Grega", GT: "Guatemalteca", GW: "Guineense", GY: "Guianense",
  HK: "Honconguesa", HN: "Hondurenha", HR: "Croata", HT: "Haitiana", HU: "Húngara", ID: "Indonésia", IE: "Irlandesa",
  IL: "Israelense", IN: "Indiana", IQ: "Iraquiana", IR: "Iraniana", IS: "Islandesa", IT: "Italiana", JM: "Jamaicana",
  JO: "Jordaniana", JP: "Japonesa", KE: "Queniana", KG: "Quirguiz", KH: "Cambojana", KI: "Quiribatiana", KM: "Comorense",
  KN: "São-cristovense", KP: "Norte-coreana", KR: "Sul-coreana", KW: "Kuwaitiana", KZ: "Cazaque", LA: "Laosiana",
  LB: "Libanesa", LC: "Santa-lucense", LI: "Liechtensteiniense", LK: "Srilanquesa", LR: "Liberiana", LS: "Lesotiana",
  LT: "Lituana", LU: "Luxemburguesa", LV: "Letã", LY: "Líbia", MA: "Marroquina", MC: "Monegasca", MD: "Moldava",
  ME: "Montenegrina", MG: "Malgaxe", MH: "Marshallina", MK: "Macedônia", ML: "Malinesa", MM: "Birmanesa", MN: "Mongol",
  MO: "Macaense", MR: "Mauritana", MT: "Maltesa", MU: "Mauriciana", MV: "Maldiva", MW: "Malauiana", MX: "Mexicana",
  MY: "Malaia", MZ: "Moçambicana", NA: "Namibiana", NE: "Nigerina", NG: "Nigeriana", NI: "Nicaraguense", NL: "Holandesa",
  NO: "Norueguesa", NP: "Nepalesa", NR: "Nauruana", NZ: "Neozelandesa", OM: "Omanense", PA: "Panamenha", PE: "Peruana",
  PG: "Papuásia", PH: "Filipina", PK: "Paquistanesa", PL: "Polonesa", PR: "Porto-riquenha", PS: "Palestina", PT: "Portuguesa",
  PW: "Palauana", PY: "Paraguaia", QA: "Catariana", RO: "Romena", RS: "Sérvia", RU: "Russa", RW: "Ruandesa", SA: "Saudita",
  SB: "Salomonense", SC: "Seichelense", SD: "Sudanesa", SE: "Sueca", SG: "Singapurense", SI: "Eslovena", SK: "Eslovaca",
  SL: "Serra-leonesa", SM: "São-marinhense", SN: "Senegalesa", SO: "Somali", SR: "Surinamesa", SS: "Sul-sudanesa",
  ST: "São-tomense", SV: "Salvadorenha", SY: "Síria", SZ: "Suazi", TD: "Chadiana", TG: "Togolesa", TH: "Tailandesa",
  TJ: "Tadjique", TL: "Timorense", TM: "Turcomena", TN: "Tunisiana", TO: "Tonganesa", TR: "Turca", TT: "Trinitária",
  TV: "Tuvaluana", TW: "Taiwanesa", TZ: "Tanzaniana", UA: "Ucraniana", UG: "Ugandense", US: "Americana", UY: "Uruguaia",
  UZ: "Uzbeque", VA: "Vaticana", VC: "São-vicentina", VE: "Venezuelana", VN: "Vietnamita", VU: "Vanuatuense", WS: "Samoana",
  YE: "Iemenita", ZA: "Sul-africana", ZM: "Zambiana", ZW: "Zimbabuana",
};

/** Outros nomes pelos quais as pessoas procuram (já sem acentos, separados por vírgula). */
const ALIASES: Record<string, string> = {
  AE: "emirados arabes, dubai, abu dhabi",
  BY: "belarus",
  CH: "helvetica",
  CI: "costa do marfim",
  CZ: "republica tcheca, checa",
  GB: "inglaterra, inglesa, escocia, escocesa, pais de gales, galesa, gra-bretanha, irlanda do norte, uk",
  KP: "coreana",
  KR: "coreana, coreia",
  LK: "cingalesa, ceilao",
  MK: "norte-macedonia",
  MM: "birmania",
  NL: "holanda, neerlandesa",
  RU: "federacao russa",
  SG: "cingapura, cingapuriana",
  SZ: "suazilandia",
  TL: "timor leste",
  US: "eua, usa, estados unidos da america, estadunidense, norte-americana",
  VA: "santa se",
};

/** "BR" → "Brasileira". Sem forma consagrada, devolve o nome do país. */
export function nationalityName(code: string): string {
  return NATIONALITY[code.toUpperCase()] ?? countryName(code);
}

export function hasNationalityName(code: string): boolean {
  return code.toUpperCase() in NATIONALITY;
}

interface Entry {
  code: string;
  name: string;
  nationality: string;
  aliases: string[];
  english: string;
}

let index: Entry[] | null = null;

/** Minúsculas, sem acentos, e hífens tratados como espaço ("sul-africana" = "sul africana"). */
const simplify = (s: string) => normalizeText(s).replace(/[-'’]/g, " ").replace(/\s+/g, " ");

function entries(): Entry[] {
  if (index) return index;
  const english = new Map(COUNTRY_NAMES.en);
  index = COUNTRY_NAMES["pt-BR"].map(([code, name]) => ({
    code,
    name: simplify(name),
    nationality: simplify(NATIONALITY[code] ?? ""),
    aliases: (ALIASES[code] ?? "").split(",").map(simplify).filter(Boolean),
    english: simplify(english.get(code) ?? ""),
  }));
  return index;
}

const startsWord = (text: string, q: string) => text.startsWith(q) || text.includes(` ${q}`);

const MIDDLE = 7;

/** Quanto menor, melhor; null = não corresponde. */
function score(e: Entry, q: string, stem: string): number | null {
  if (e.name === q || e.nationality === q || e.aliases.includes(q)) return 0;
  if (q.length === 2 && e.code.toLowerCase() === q) return 1;
  if (e.name.startsWith(q)) return 2;
  if (e.nationality.startsWith(stem)) return 3;
  if (startsWord(e.name, q) || startsWord(e.nationality, stem)) return 4;
  if (e.aliases.some((a) => startsWord(a, stem))) return 5;
  if (e.english.startsWith(q)) return 6;
  if (q.length >= 3 && (e.name.includes(q) || e.nationality.includes(stem))) return MIDDLE;
  return null;
}

/**
 * Códigos dos países que correspondem à busca, do mais para o menos provável.
 * "brasileiro" e "brasileiros" encontram "brasileira": a terminação de gênero/plural é ignorada.
 */
export function searchCountries(query: string): string[] {
  const q = simplify(query);
  if (!q) return [...COUNTRY_CODES];
  const trimmed = q.replace(/(os|as|o|a)$/, "");
  const stem = q.length >= 5 && trimmed.length >= 4 ? trimmed : q;
  const found = entries()
    .map((e, order) => ({ code: e.code, order, rank: score(e, q, stem) }))
    .filter((r): r is { code: string; order: number; rank: number } => r.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.order - b.order);
  // Trecho no meio da palavra ("bra" em "Gibraltar") só ajuda quando não há nada melhor.
  const exact = found.filter((r) => r.rank < MIDDLE);
  return (exact.length ? exact : found).map((r) => r.code);
}
