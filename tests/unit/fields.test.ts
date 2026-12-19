import { describe, expect, it } from "vitest";
import { COLLECTION_KINDS, COLLECTIONS } from "@/modules/profiles/fields";

describe.each(COLLECTION_KINDS)("formulário de %s", (kind) => {
  const spec = COLLECTIONS[kind];
  const names = spec.fields.map((f) => f.name);
  const grouped = spec.groups.flatMap((g) => g.fields);

  // O servidor lê um campo ausente como vazio: esquecer um campo no formulário apagaria o dado salvo.
  it("mostra cada campo em exatamente um bloco", () => {
    expect([...grouped].sort()).toEqual([...names].sort());
  });

  it("deixa os obrigatórios fora da parte recolhida", () => {
    const hidden = new Set(spec.groups.filter((g) => g.more).flatMap((g) => g.fields));
    expect(spec.fields.filter((f) => f.required && hidden.has(f.name)).map((f) => f.name)).toEqual([]);
  });

  it("só depende de campos que existem", () => {
    for (const f of spec.fields) if (f.showWhen) expect(names).toContain(f.showWhen.field);
  });
});
