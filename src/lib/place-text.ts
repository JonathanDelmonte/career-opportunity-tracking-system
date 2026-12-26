import { countryName } from "./countries";
import { isRegion, REGION_LABELS } from "./regions";
import { listText } from "./utils";

/** Nomes de lugar dentro de uma frase, com o artigo certo: "no Brasil", "na Alemanha", "em Portugal". */

type Article = "" | "o" | "a" | "os" | "as";

const ARTICLES = new Map<string, Article>(
  (
    [
      ["", "AD AG AI AO AW BB BD BF BL BN BW BZ CM CU CV CW CY DM FJ GD GG GH GI GP GU HK HN IL JE KI KN LC LI LU MC ME MF MG MM MO MS MT MU MZ NR NU OM PM PR PT PW RW SG SH SJ SL SM ST SV SX SZ TK TL TO TT TV TW UG VC VU WF WS YT WORLDWIDE"],
      ["o", "AF AZ BH BI BJ BR BT CA CD CL DJ EC EG EH GA GB HT IO IQ IR JP KE KG KH KW KZ LA LB LK LS MA ML MW MX NE NP PA PE PK PY QA SD SN SR SS TD TG TJ TM UY UZ VN YE ZW"],
      ["os", "AE BQ NL PS TF US"],
      ["as", "AX BM BS CC CK FK FO GS HM KM KY MH MP MV PH PN SB SC TC UM VG VI AMERICAS"],
    ] as [Article, string][]
  ).flatMap(([article, codes]) => codes.split(" ").map((code): [string, Article] => [code, article])),
);

/** Os lugares de um código: um só, menos no "EMEA", que são três. */
function namesOf(code: string): [Article, string][] {
  if (code === "EMEA") return [["a", "Europa"], ["o", "Oriente Médio"], ["a", "África"]];
  return [[ARTICLES.get(code) ?? "a", isRegion(code) ? REGION_LABELS[code] : countryName(code)]];
}

const inside = ([article, name]: [Article, string]) => `${article ? `n${article}` : "em"} ${name}`;
const phrase = (codes: readonly string[], max: number, one: (place: [Article, string]) => string, rest: (n: number) => string) => {
  const shown = codes.length > max + 1 ? codes.slice(0, max) : codes;
  return listText([...shown.flatMap(namesOf).map(one), ...(shown.length < codes.length ? [rest(codes.length - shown.length)] : [])]);
};

/** "no Brasil", "nos Estados Unidos e no Canadá", "na Alemanha, na Áustria, na Bélgica, na Bulgária e em mais 23 países". */
export const inPlaces = (codes: readonly string[], max = 4): string => phrase(codes, max, inside, (n) => `em mais ${n} países`);
export const inPlace = (code: string): string => inPlaces([code]);

/** "do Brasil", "da Alemanha", "de Portugal". */
export const ofPlace = (code: string): string => phrase([code], 1, ([article, name]) => `d${article || "e"} ${name}`, String);

/** "o Brasil e a Alemanha", para depois de "para" ou de um verbo. */
export const thePlaces = (codes: readonly string[], max = 4): string => phrase(codes, max, ([article, name]) => `${article} ${name}`.trim(), (n) => `mais ${n} países`);
