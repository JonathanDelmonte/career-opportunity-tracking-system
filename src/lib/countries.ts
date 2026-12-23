/**
 * Países (ISO 3166-1 alfa-2).
 * Os nomes vêm de tabelas estáticas (src/lib/locale-names.ts) para que servidor e navegador exibam
 * exatamente o mesmo texto. Intl.DisplayNames é só o fallback para idiomas fora da tabela.
 */
import { COUNTRY_NAMES, type NameLocale } from "./locale-names";

const ISO_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO " +
  "JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR " +
  "MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO " +
  "RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV " +
  "TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";

export const COUNTRY_CODES: readonly string[] = ISO_CODES.split(" ");

/** ISO 3166-1 alfa-3, na mesma ordem: alguns sites escrevem "São Paulo, BRA". */
const ISO3_CODES =
  "AND ARE AFG ATG AIA ALB ARM AGO ATA ARG ASM AUT AUS ABW ALA AZE BIH BRB BGD BEL BFA BGR BHR BDI BEN BLM BMU BRN BOL " +
  "BES BRA BHS BTN BVT BWA BLR BLZ CAN CCK COD CAF COG CHE CIV COK CHL CMR CHN COL CRI CUB CPV CUW CXR CYP CZE DEU DJI " +
  "DNK DMA DOM DZA ECU EST EGY ESH ERI ESP ETH FIN FJI FLK FSM FRO FRA GAB GBR GRD GEO GUF GGY GHA GIB GRL GMB GIN GLP " +
  "GNQ GRC SGS GTM GUM GNB GUY HKG HMD HND HRV HTI HUN IDN IRL ISR IMN IND IOT IRQ IRN ISL ITA JEY JAM JOR JPN KEN KGZ " +
  "KHM KIR COM KNA PRK KOR KWT CYM KAZ LAO LBN LCA LIE LKA LBR LSO LTU LUX LVA LBY MAR MCO MDA MNE MAF MDG MHL MKD MLI " +
  "MMR MNG MAC MNP MTQ MRT MSR MLT MUS MDV MWI MEX MYS MOZ NAM NCL NER NFK NGA NIC NLD NOR NPL NRU NIU NZL OMN PAN PER " +
  "PYF PNG PHL PAK POL SPM PCN PRI PSE PRT PLW PRY QAT REU ROU SRB RUS RWA SAU SLB SYC SDN SWE SGP SHN SVN SJM SVK SLE " +
  "SMR SEN SOM SUR SSD STP SLV SXM SYR SWZ TCA TCD ATF TGO THA TJK TKL TLS TKM TUN TON TUR TTO TUV TWN TZA UKR UGA UMI " +
  "USA URY UZB VAT VCT VEN VGB VIR VNM VUT WLF WSM YEM MYT ZAF ZMB ZWE";

const ISO3 = new Map(ISO3_CODES.split(" ").map((code, i) => [COUNTRY_CODES[i]!, code]));
export const countryCode3 = (code: string | null | undefined): string | null => (code ? (ISO3.get(code) ?? null) : null);

const FROM_ISO3 = new Map([...ISO3].map(([code, code3]) => [code3, code]));
/** "BRA" → "BR". */
export const fromCountryCode3 = (code3: string): string | null => FROM_ISO3.get(code3.toUpperCase()) ?? null;

/** União Europeia — 27 Estados-membros. */
export const EU_MEMBERS: readonly string[] = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
];

/** EEE (Espaço Econômico Europeu) além da UE. */
export const EEA_NON_EU: readonly string[] = ["IS", "LI", "NO"];

/** Suíça — livre circulação por acordo bilateral com a UE. */
export const SWITZERLAND = "CH";

/**
 * Países do Acordo de Residência do Mercosul (Estados Partes e Associados que o aplicam).
 * Dá direito a solicitar residência temporária com autorização de trabalho — não é automático.
 */
export const MERCOSUR_RESIDENCE: readonly string[] = ["AR", "BR", "PY", "UY", "BO", "CL", "PE", "CO", "EC"];

export const REGION_PRESETS: Record<string, { label: string; countries: readonly string[] }> = {
  EU: { label: "União Europeia (27)", countries: EU_MEMBERS },
  EEA: { label: "Espaço Econômico Europeu (UE + IS, LI, NO)", countries: [...EU_MEMBERS, ...EEA_NON_EU] },
  EU_FREE_MOVEMENT: {
    label: "Livre circulação europeia (UE + EEE + Suíça)",
    countries: [...EU_MEMBERS, ...EEA_NON_EU, SWITZERLAND],
  },
  MERCOSUR: { label: "Acordo de Residência do Mercosul", countries: MERCOSUR_RESIDENCE },
};

const NAME_MAPS = new Map<string, Map<string, string>>(
  Object.entries(COUNTRY_NAMES).map(([locale, rows]) => [locale, new Map(rows)]),
);
const nameCache = new Map<string, Intl.DisplayNames>();

/** "pt" → "pt-BR"; "en-US" → "en". */
export function nameLocale(locale: string): NameLocale | null {
  if (locale === "pt-BR" || locale.slice(0, 2) === "pt") return "pt-BR";
  const base = locale.slice(0, 2);
  return base in COUNTRY_NAMES ? (base as NameLocale) : null;
}

export function countryName(code: string | null | undefined, locale = "pt-BR"): string {
  if (!code) return "";
  const upper = code.toUpperCase();
  const known = nameLocale(locale);
  if (known) return NAME_MAPS.get(known)?.get(upper) ?? upper;
  try {
    let dn = nameCache.get(locale);
    if (!dn) {
      dn = new Intl.DisplayNames([locale], { type: "region", fallback: "code" });
      nameCache.set(locale, dn);
    }
    return dn.of(upper) ?? upper;
  } catch {
    return upper;
  }
}

export function isCountryCode(code: string): boolean {
  return COUNTRY_CODES.includes(code.toUpperCase());
}

/** Lista ordenada por nome para seletores (ordem fixa, gerada junto com a tabela). */
export function countryOptions(locale = "pt-BR"): { value: string; label: string }[] {
  const rows = COUNTRY_NAMES[nameLocale(locale) ?? "pt-BR"];
  return rows.map(([value, label]) => ({ value, label }));
}

/** Emoji de bandeira a partir do código ISO. */
export function flagEmoji(code: string): string {
  return code
    .toUpperCase()
    .replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)));
}
