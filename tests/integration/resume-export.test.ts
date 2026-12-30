import { beforeEach, describe, expect, it } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { prisma } from "@/lib/db";
import { sniffFile } from "@/modules/documents/sniff";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { renderResumeDocx } from "@/modules/resumes/render-docx";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { NotFoundError } from "@/modules/profiles/access";
import { currentModel, deleteResume, duplicateResume, restoreVersion, ResumeRuleError, snapshotForDownload, snapshotResume, updateResume, versionForDownload } from "@/modules/resumes/service";
import { META, makeProfile, makeUser, personalInput, resetDatabase } from "./helpers";

beforeEach(resetDatabase);

describe("exportação do currículo", () => {
  it("monta o currículo mestre a partir do perfil e gera PDF de uma página e DOCX válidos", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await updatePersonal(userId, profile.id, personalInput(), META);
    const master = await prisma.resume.findFirstOrThrow({ where: { profileId: profile.id, kind: "MASTER" } });

    const { model } = await currentModel(userId, master.id);
    expect(model.name).toBe("Ana Beatriz Teste");

    const pdf = await renderResumePdf(model, master.template);
    expect(sniffFile(pdf)).toBe("pdf");
    const doc = await getDocumentProxy(new Uint8Array(pdf));
    try {
      expect(doc.numPages).toBe(1);
      const { text } = await extractText(doc, { mergePages: true });
      expect(text.toUpperCase()).toContain("ANA BEATRIZ TESTE");
      expect(text).toContain("ana.contato@example.com");
    } finally {
      await doc.loadingTask.destroy();
    }

    const docx = await renderResumeDocx(model, master.template);
    expect(sniffFile(docx)).toBe("docx");
  });

  it("cada exportação registra uma versão imutável, sem duplicar conteúdo idêntico", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    const master = await prisma.resume.findFirstOrThrow({ where: { profileId: profile.id, kind: "MASTER" } });

    const first = await snapshotResume(userId, master.id, { origin: "EXPORT", label: "Exportação PDF" }, META);
    const second = await snapshotResume(userId, master.id, { origin: "EXPORT", label: "Exportação PDF" }, META);
    expect(second.version.id).toBe(first.version.id);

    await updatePersonal(userId, profile.id, personalInput({ headline: "Novo título profissional" }), META);
    const third = await snapshotResume(userId, master.id, { origin: "EXPORT", label: "Exportação PDF" }, META);
    expect(third.version.number).toBe(first.version.number + 1);
    expect(await prisma.resumeVersion.count({ where: { resumeId: master.id } })).toBe(2);
  });

  it("PDF e Word baixados ao mesmo tempo ficam na mesma versão", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    const master = await prisma.resume.findFirstOrThrow({ where: { profileId: profile.id, kind: "MASTER" } });
    for (let round = 1; round <= 4; round++) {
      await updatePersonal(userId, profile.id, personalInput({ headline: `Título ${round}` }), META);
      const snaps = await Promise.all(["PDF", "Word", "PDF", "Word", "PDF"].map((label) => snapshotResume(userId, master.id, { origin: "EXPORT", label }, META)));
      expect(new Set(snaps.map((s) => s.version.id)).size).toBe(1);
      expect(await prisma.resumeVersion.count({ where: { resumeId: master.id } })).toBe(round);
    }
  });
});

describe("versões guardadas", () => {
  async function setup() {
    const userId = await makeUser("ana@example.com");
    const { id: profileId } = await makeProfile(userId);
    const resume = await prisma.resume.findFirstOrThrow({ where: { profileId, kind: "MASTER" } });
    const keep = (label: string | null) => snapshotResume(userId, resume.id, { origin: "MANUAL_SNAPSHOT", label }, META);
    const download = () => snapshotForDownload(userId, resume.id, "pdf", META);
    const versions = () => prisma.resumeVersion.findMany({ where: { resumeId: resume.id }, orderBy: { number: "asc" }, select: { number: true, label: true, origin: true } });
    return { userId, profileId, resume, keep, download, versions };
  }

  it("dar nome ao que acabou de ser baixado não cria outra versão", async () => {
    const { keep, download, versions } = await setup();
    await download();
    expect(await keep("Enviado à Loja Serra Verde")).toMatchObject({ kept: true, created: false });
    expect(await versions()).toEqual([{ number: 1, label: "Enviado à Loja Serra Verde", origin: "MANUAL_SNAPSHOT" }]);
    // Baixar de novo, sem mudar nada, não mexe no nome.
    expect(await download()).toMatchObject({ kept: false, created: false });
    expect(await versions()).toHaveLength(1);
  });

  it("guarda quando cada versão foi baixada pela última vez, seja qual for a origem dela", async () => {
    const { userId, resume, keep, download } = await setup();
    const downloads = async () => {
      const list = await prisma.resumeVersion.findMany({ where: { resumeId: resume.id }, orderBy: { number: "asc" }, select: { downloadedAt: true } });
      return list.map((v) => v.downloadedAt !== null);
    };
    // Usado numa candidatura (freeze.ts): a versão é automática, mas a pessoa não baixou nada.
    await snapshotResume(userId, resume.id, { origin: "EXPORT", label: "Usado em candidatura" }, META);
    expect(await downloads()).toEqual([false]);
    // Baixar o que não mudou não cria outra versão, mas ela passa a constar como baixada.
    await download();
    expect(await downloads()).toEqual([true]);
    await updateResume(userId, resume.id, { title: "Currículo", language: "en", template: "MODERN", targetArea: null, config: {} }, META);
    const { version } = await keep("Outra");
    expect(await downloads()).toEqual([true, false]);
    expect((await versionForDownload(userId, resume.id, version.id)).content.language).toBe("en");
    expect(await downloads()).toEqual([true, true]);
    const caio = await makeUser("caio@example.com");
    await expect(versionForDownload(caio, resume.id, version.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("o mesmo currículo enviado a dois lugares fica registrado duas vezes", async () => {
    const { keep, versions } = await setup();
    await keep("Loja A");
    expect(await keep("Loja A")).toMatchObject({ kept: false });
    expect(await keep(null)).toMatchObject({ kept: false });
    expect(await keep("Loja B")).toMatchObject({ kept: true, created: true });
    expect((await versions()).map((v) => v.label)).toEqual(["Loja A", "Loja B"]);
  });

  it("voltar a uma versão traz as escolhas de antes, e não o nome do currículo", async () => {
    const { userId, resume, keep } = await setup();
    const { version } = await keep("Antes");
    const meta = { title: "Outro nome", language: "en" as const, template: "MODERN" as const, targetArea: null };
    await updateResume(userId, resume.id, { ...meta, config: { headline: "Só neste" } }, META);
    await restoreVersion(userId, resume.id, version.id, META);
    const after = await prisma.resume.findUniqueOrThrow({ where: { id: resume.id } });
    expect(after).toMatchObject({ title: "Outro nome", language: resume.language, template: resume.template });
    expect(after.config).toMatchObject({ headline: null });
  });
});

describe("cópias do currículo", () => {
  it("duplica com nome próprio, exclui a cópia e protege o principal", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const { id: profileId } = await makeProfile(ana);
    const main = await prisma.resume.findFirstOrThrow({ where: { profileId, kind: "MASTER" } });
    const first = await duplicateResume(ana, main.id, META);
    const second = await duplicateResume(ana, main.id, META);
    expect([first.title, second.title]).toEqual([`${main.title} (cópia)`, `${main.title} (cópia) 2`]);
    expect(first.kind).toBe("VARIANT");

    await expect(duplicateResume(bruno, main.id, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteResume(bruno, first.id, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteResume(ana, main.id, META)).rejects.toBeInstanceOf(ResumeRuleError);
    await deleteResume(ana, first.id, META);
    expect((await prisma.resume.findMany({ where: { profileId }, select: { id: true } })).map((r) => r.id).sort()).toEqual([main.id, second.id].sort());
  });
});
