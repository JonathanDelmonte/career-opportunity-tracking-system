import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { RESUME_TEMPLATES } from "@/modules/resumes/config";
import { applyImport, importPayloadSchema } from "@/modules/resumes/import/apply";
import { extractResumeText } from "@/modules/resumes/import/extract";
import { reviewItems, reviewPersonal } from "@/modules/resumes/import/items";
import { knownItems } from "@/modules/resumes/import/known";
import { parseResumeText } from "@/modules/resumes/import/parse";
import { renderResumeDocx } from "@/modules/resumes/render-docx";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { currentModel } from "@/modules/resumes/service";
import { META, makeProfile, makeUser, personalInput, resetDatabase } from "./helpers";

beforeEach(resetDatabase);

const RESUME = `Ana Beatriz Teste
Desenvolvedora Front-end
ana.nova@example.com | (31) 97777-6666 | Contagem, MG

EXPERIÊNCIA
Desenvolvedora Front-end — Escola Horizonte
mar. 2024 – atual
- Refiz a área do aluno
Estagiária — Loja Serra Verde
fev. 2023 – fev. 2024
- Automatizei testes do carrinho

FORMAÇÃO
Bacharelado em Ciência da Computação
Universidade Federal de Minas Gerais
fev. 2022 – dez. 2026

PROJETOS
Mapa Acessível | jan. 2024 – atual
- Rampas e elevadores da cidade

CERTIFICAÇÕES
React Avançado — Alura — ago. 2023

COMPETÊNCIAS
TypeScript, React

IDIOMAS
Inglês — C1`;

/** A revisão como a tela mostra: o que foi lido, comparado com o perfil de agora. */
async function review(userId: string, profileId: string) {
  const parsed = parseResumeText(RESUME);
  const profile = await loadProfileAggregate(userId, profileId);
  return { items: reviewItems(parsed, knownItems(profile)), personal: reviewPersonal(parsed, profile.personal ?? {}), profile };
}

async function setup() {
  const userId = await makeUser("ana@example.com");
  const { id: profileId } = await makeProfile(userId);
  await updatePersonal(userId, profileId, personalInput(), META);
  return { userId, profileId };
}

const payload = (profileId: string, data: object) => importPayloadSchema.parse({ profileId, ...data });

describe("importação de currículo", () => {
  it("leva ao perfil só o que foi escolhido, e importar de novo não traz nada em dobro", async () => {
    const { userId, profileId } = await setup();
    const { items, personal } = await review(userId, profileId);
    expect(items.map((i) => i.kind).sort()).toEqual(["certification", "education", "experience", "experience", "language", "project", "skill", "skill"]);
    expect(items.some((i) => i.duplicate || i.errors)).toBe(false);

    const chosen = items.filter((i) => i.data.title !== "Estagiária");
    const r = await applyImport(userId, payload(profileId, { items: chosen, personal: Object.fromEntries(personal.map((p) => [p.field, p.value])) }), META);
    expect(r).toMatchObject({ failed: [], personalError: null });
    expect(r.applied).toHaveLength(chosen.length);

    const after = await review(userId, profileId);
    expect(after.items.filter((i) => !i.duplicate).map((i) => i.data.title)).toEqual(["Estagiária"]);
    expect(after.personal).toEqual([]);
    expect(after.profile.experiences[0]).toMatchObject({ title: "Desenvolvedora Front-end", isCurrent: true, highlights: ["Refiz a área do aluno"] });
    // O que o arquivo não traz continua no perfil.
    expect(after.profile.personal).toMatchObject({ city: "Contagem", contactEmail: "ana.nova@example.com", address: "Rua Exemplo, 100", summary: "Resumo profissional de teste." });
    expect(after.profile.personal!.birthDate!.toISOString().slice(0, 10)).toBe("2000-05-10");
  });

  it("um item que não serve é devolvido com o motivo, e os outros entram", async () => {
    const { userId, profileId } = await setup();
    const { items } = await review(userId, profileId);
    const [job, ...rest] = items.filter((i) => i.kind === "experience" || i.kind === "skill");
    const r = await applyImport(userId, payload(profileId, { items: [{ ...job!, data: { ...job!.data, title: "" } }, ...rest] }), META);
    expect(r.applied).toHaveLength(rest.length);
    expect(r.failed).toEqual([expect.objectContaining({ key: job!.key, fieldErrors: { title: [expect.any(String)] } })]);
    expect(await prisma.experience.count({ where: { profileId } })).toBe(1);
  });

  it("dado pessoal inválido não muda nada do que já estava", async () => {
    const { userId, profileId } = await setup();
    const r = await applyImport(userId, payload(profileId, { personal: { city: "Betim", contactEmail: "isto não é e-mail" } }), META);
    expect(r.personalApplied).toEqual([]);
    expect(Object.keys(r.personalError!.fieldErrors!)).toEqual(["contactEmail"]);
    const { personal } = await loadProfileAggregate(userId, profileId);
    expect(personal).toMatchObject({ city: "Belo Horizonte", contactEmail: "ana.contato@example.com" });
  });

  it("não grava no perfil de outra conta", async () => {
    const { userId, profileId } = await setup();
    const { items } = await review(userId, profileId);
    const bruno = await makeUser("bruno@example.com");
    await expect(applyImport(bruno, payload(profileId, { items, personal: { city: "Betim" } }), META)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.experience.count()).toBe(0);
    expect((await loadProfileAggregate(userId, profileId)).personal!.city).toBe("Belo Horizonte");
  });

  it("o currículo exportado pelo Farol volta inteiro, em todos os modelos", async () => {
    const { userId, profileId } = await setup();
    const { items, personal } = await review(userId, profileId);
    await applyImport(userId, payload(profileId, { items, personal: Object.fromEntries(personal.map((p) => [p.field, p.value])) }), META);
    const { id } = await prisma.resume.findFirstOrThrow({ where: { profileId, kind: "MASTER" } });
    const { model } = await currentModel(userId, id);
    const profile = await loadProfileAggregate(userId, profileId);

    for (const template of RESUME_TEMPLATES) {
      for (const file of [await renderResumePdf(model, template), await renderResumeDocx(model, template)]) {
        const read = parseResumeText((await extractResumeText(file)).text);
        const found = reviewItems(read, knownItems(profile));
        expect(found.map((i) => i.kind).sort()).toEqual(items.map((i) => i.kind).sort());
        expect(found.filter((i) => !i.duplicate)).toEqual([]);
        expect(reviewPersonal(read, profile.personal ?? {})).toEqual([]);
        expect(read.unclassified).toEqual([]);
      }
    }
  });
});
