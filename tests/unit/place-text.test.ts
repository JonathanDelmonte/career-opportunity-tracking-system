import { describe, expect, it } from "vitest";
import { COUNTRY_CODES } from "@/lib/countries";
import { inPlace, inPlaces, ofPlace, thePlaces } from "@/lib/place-text";
import { REGIONS } from "@/lib/regions";

describe("nomes de lugar dentro de uma frase", () => {
  it("usa o artigo de cada país e de cada região", () => {
    expect(["BR", "DE", "PT", "US", "PH", "CV", "EUROPE", "AMERICAS", "WORLDWIDE"].map(inPlace)).toEqual([
      "no Brasil", "na Alemanha", "em Portugal", "nos Estados Unidos", "nas Filipinas", "em Cabo Verde", "na Europa", "nas Américas", "em qualquer país",
    ]);
    expect(["BR", "DE", "PT", "US", "PH", "EMEA"].map(ofPlace)).toEqual(["do Brasil", "da Alemanha", "de Portugal", "dos Estados Unidos", "das Filipinas", "da Europa, do Oriente Médio e da África"]);
  });

  it("junta vários e resume a partir de muitos", () => {
    expect(inPlaces(["US", "CA"])).toBe("nos Estados Unidos e no Canadá");
    expect(thePlaces(["DE", "PT", "NL"])).toBe("a Alemanha, Portugal e os Países Baixos");
    // Um a mais do que o limite aparece com o nome: "e em mais 1 país" não economizaria nada.
    expect(inPlaces(["DE", "AT", "BE", "BG", "HR"])).toBe("na Alemanha, na Áustria, na Bélgica, na Bulgária e na Croácia");
    expect(inPlaces(["DE", "AT", "BE", "BG", "HR", "CZ"])).toBe("na Alemanha, na Áustria, na Bélgica, na Bulgária e em mais 2 países");
  });

  it("todo código tem um nome", () => {
    for (const code of [...COUNTRY_CODES, ...REGIONS]) expect(inPlace(code)).toMatch(/^(em|n[ao]s?) \p{L}.+/u);
  });
});
