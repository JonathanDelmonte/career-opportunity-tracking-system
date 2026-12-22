/**
 * Telefone internacional a partir do que a pessoa digitou no perfil. Formulários pedem o país e o
 * número separados (ou o número com o código do país), então o texto livre é separado nas duas partes.
 * Quando não dá para saber o país, o número volta como foi digitado.
 */

/** Códigos de discagem dos países mais comuns nas vagas (ITU E.164). */
const DIAL_CODES: Record<string, string> = {
  BR: "55", PT: "351", US: "1", CA: "1", MX: "52", AR: "54", CL: "56", CO: "57", PE: "51", UY: "598", PY: "595", BO: "591", EC: "593", VE: "58",
  CR: "506", PA: "507", GT: "502", SV: "503", HN: "504", NI: "505", CU: "53",
  ES: "34", FR: "33", IT: "39", DE: "49", GB: "44", IE: "353", NL: "31", BE: "32", LU: "352", CH: "41", AT: "43", DK: "45", SE: "46", NO: "47", FI: "358", IS: "354",
  PL: "48", CZ: "420", SK: "421", HU: "36", RO: "40", BG: "359", GR: "30", HR: "385", SI: "386", EE: "372", LV: "371", LT: "370", MT: "356", CY: "357", LI: "423",
  RS: "381", BA: "387", ME: "382", MK: "389", AL: "355", UA: "380", MD: "373", TR: "90", IL: "972", AE: "971", SA: "966", QA: "974", EG: "20", MA: "212", TN: "216",
  ZA: "27", NG: "234", KE: "254", AO: "244", MZ: "258", CV: "238", IN: "91", PK: "92", BD: "880", CN: "86", HK: "852", TW: "886", JP: "81", KR: "82", SG: "65",
  MY: "60", TH: "66", VN: "84", PH: "63", ID: "62", AU: "61", NZ: "64",
};

/** País de cada código. "+1" é dos Estados Unidos por padrão (Canadá só quando é o país da pessoa). */
const COUNTRY_BY_DIAL = new Map<string, string>();
for (const [country, dial] of Object.entries(DIAL_CODES)) if (!COUNTRY_BY_DIAL.has(dial)) COUNTRY_BY_DIAL.set(dial, country);
COUNTRY_BY_DIAL.set("1", "US");

export interface PhoneParts {
  /** Como a pessoa digitou. */
  raw: string;
  /** "+5511987654321"; nulo quando não dá para saber o país. */
  e164: string | null;
  /** País ISO e código de discagem, quando identificados. */
  country: string | null;
  dial: string | null;
  /** Número sem o código do país, só dígitos. */
  national: string;
}

export function dialCode(country: string | null | undefined): string | null {
  return country ? (DIAL_CODES[country.toUpperCase()] ?? null) : null;
}

export function parsePhone(raw: string | null | undefined, residence: string | null | undefined): PhoneParts | null {
  const text = raw?.trim();
  if (!text) return null;
  let digits = text.replace(/\D/g, "");
  if (digits.length < 6) return null;
  const home = residence?.toUpperCase() ?? null;
  const international = /^\s*(\+|00)/.test(text);
  if (international && /^\s*00/.test(text)) digits = digits.replace(/^00/, "");

  if (international) {
    const homeDial = dialCode(home);
    // O código do país onde a pessoa mora tem prioridade (+1 vale para Estados Unidos e Canadá).
    if (home && homeDial && digits.startsWith(homeDial)) return { raw: text, e164: `+${digits}`, country: home, dial: homeDial, national: digits.slice(homeDial.length) };
    for (const size of [3, 2, 1]) {
      const dial = digits.slice(0, size);
      const country = COUNTRY_BY_DIAL.get(dial);
      if (country) return { raw: text, e164: `+${digits}`, country, dial, national: digits.slice(size) };
    }
    return { raw: text, e164: `+${digits}`, country: null, dial: null, national: digits };
  }

  const dial = dialCode(home);
  if (!home || !dial) return { raw: text, e164: null, country: null, dial: null, national: digits };
  // "55 11 98765-4321" digitado sem o "+": no Brasil, 12 ou 13 dígitos começando com 55 já têm o código.
  if (home === "BR" && digits.startsWith("55") && digits.length >= 12) digits = digits.slice(2);
  // Zero de discagem nacional ("011 98765-4321", "0171 ..."), que não entra no número internacional. A Itália mantém o zero.
  const national = home === "IT" ? digits : digits.replace(/^0+/, "");
  return { raw: text, e164: `+${dial}${national}`, country: home, dial, national };
}
