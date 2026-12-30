import { describe, expect, it } from "vitest";
import type { ProfileAggregate } from "@/modules/profiles/aggregate";
import { nextSteps, profileCompleteness } from "@/modules/profiles/completeness";

/** Um perfil recém-criado, só com o nome e o que o teste disser. */
const profile = (isMinor: boolean, personal: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    isMinor,
    personal: { fullName: "Teste", ...personal },
    nationalities: [],
    educations: [],
    experiences: [],
    projects: [],
    skills: [],
    languages: [],
    instructions: [],
    preferences: null,
  }) as unknown as ProfileAggregate;

const steps = (p: ProfileAggregate) => nextSteps(profileCompleteness(p).items);

describe("próximos passos do perfil", () => {
  it("num perfil de menor, a autorização do responsável vem antes de tudo, porque sem ela o Farol fica parado", () => {
    const [first, second] = steps(profile(true));
    expect(first).toMatchObject({ key: "guardian", urgent: true, href: "/perfis/p1/dados#responsavel" });
    expect(second).toMatchObject({ key: "experience" });
    expect(second!.urgent).toBeUndefined();
  });

  it("registrada a autorização, ela sai da lista; num perfil de adulto, nem existe", () => {
    const done = profile(true, { guardianName: "Responsável Teste", guardianConsentAt: new Date("2026-12-01T12:00:00Z") });
    expect(steps(done).map((s) => s.key)).not.toContain("guardian");
    expect(profileCompleteness(profile(false)).items.map((i) => i.key)).not.toContain("guardian");
  });

  it("o resto segue do que mais conta para o que menos conta", () => {
    const weights = steps(profile(false)).map((s) => s.weight);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
  });
});
