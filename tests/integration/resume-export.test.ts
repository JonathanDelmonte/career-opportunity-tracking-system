import { beforeEach, describe, expect, it } from "vitest";
import { extractText, getDocumentProxy } from "unpdf";
import { prisma } from "@/lib/db";
import { sniffFile } from "@/modules/documents/sniff";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { renderResumeDocx } from "@/modules/resumes/render-docx";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { currentModel, snapshotResume } from "@/modules/resumes/service";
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
});
