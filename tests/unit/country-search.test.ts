import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COUNTRY_CODES, EU_MEMBERS, countryCode3 } from "@/lib/countries";
import { hasNationalityName, nationalityName, searchCountries } from "@/lib/country-search";

describe("busca de países", () => {
  it.each([
    ["brasil", "BR"],
    ["Brasileira", "BR"],
    ["brasileiro", "BR"],
    ["brasileiros", "BR"],
    ["BRA", "BR"],
    ["br", "BR"],
    ["brazil", "BR"],
    ["italiana", "IT"],
    ["italiano", "IT"],
    ["it", "IT"],
    ["português", "PT"],
    ["portugues", "PT"],
    ["alemão", "DE"],
    ["alemã", "DE"],
    ["germany", "DE"],
    ["EUA", "US"],
    ["americano", "US"],
    ["estadunidense", "US"],
    ["inglaterra", "GB"],
    ["inglês", "GB"],
    ["holanda", "NL"],
    ["japones", "JP"],
    ["suíço", "CH"],
    ["grego", "GR"],
    ["sul africano", "ZA"],
    ["coreia do sul", "KR"],
    ["república tcheca", "CZ"],
  ])("%s → %s", (query, code) => {
    expect(searchCountries(query)[0]).toBe(code);
  });

  it("encontra por qualquer palavra do nome", () => {
    expect(searchCountries("unidos")).toEqual(expect.arrayContaining(["US", "AE"]));
    expect(searchCountries("sul")).toEqual(expect.arrayContaining(["ZA", "KR"]));
  });

  it("não devolve países sem relação com o texto", () => {
    expect(searchCountries("bra")).toEqual(["BR"]);
    expect(searchCountries("raltar")).toEqual(["GI"]); // trecho do meio: só quando não há nada melhor
    expect(searchCountries("xyzxyz")).toEqual([]);
  });

  it("sem texto, devolve todos", () => {
    expect(searchCountries("  ")).toHaveLength(COUNTRY_CODES.length);
  });
});

describe("nacionalidades", () => {
  it("usa a forma feminina e cai para o nome do país quando não há forma consagrada", () => {
    expect(nationalityName("BR")).toBe("Brasileira");
    expect(nationalityName("br")).toBe("Brasileira");
    expect(nationalityName("AQ")).toBe("Antártida");
  });

  it("cobre toda a União Europeia e os países mais comuns", () => {
    for (const code of [...EU_MEMBERS, "BR", "US", "GB", "JP", "AR", "UY", "PY", "CH", "AO", "MZ", "CV"])
      expect(hasNationalityName(code), code).toBe(true);
  });

  it("traduz para o código de três letras que alguns sites usam", () => {
    expect(["BR", "PT", "IT", "DE", "US", "CH", "ZW"].map(countryCode3)).toEqual(["BRA", "PRT", "ITA", "DEU", "USA", "CHE", "ZWE"]);
    expect(new Set(COUNTRY_CODES.map(countryCode3)).size).toBe(COUNTRY_CODES.length);
    expect(countryCode3("XX")).toBeNull();
  });

  it("todo país da lista tem bandeira local", () => {
    const missing = COUNTRY_CODES.filter((c) => !existsSync(path.resolve("public/flags", `${c.toLowerCase()}.svg`)));
    expect(missing).toEqual([]);
  });
});
