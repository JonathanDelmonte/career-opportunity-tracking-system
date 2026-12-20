import { describe, expect, it } from "vitest";
import { guessKind, kindsFor, looksLikeResume, withoutExtension } from "@/modules/documents/kinds";

describe("tipo do documento pelo nome do arquivo", () => {
  it.each([
    ["Certificado_React (1).pdf", "CERTIFICATE"],
    ["Histórico-Escolar.png", "TRANSCRIPT"],
    ["RG_frente.jpg", "ID_DOCUMENT"],
    ["Carta de apresentação.docx", "COVER_LETTER"],
    ["Portfólio 2026.pdf", "PORTFOLIO"],
    ["IMG_2024.jpg", null],
    // "argentina" tem "rg" no meio, e não é um RG.
    ["viagem-argentina.jpg", null],
    // Certificado precisa ser PDF ou imagem: num Word, a pessoa escolhe.
    ["certificado.docx", null],
  ])("%s → %s", (fileName, kind) => {
    expect(guessKind(fileName)).toBe(kind);
  });

  it("só oferece os tipos que aceitam o formato, e nunca o de currículo importado", () => {
    expect(kindsFor("carta.docx")).toEqual(["COVER_LETTER", "OTHER"]);
    expect(kindsFor("foto.JPEG")).not.toContain("COVER_LETTER");
    expect(kindsFor("sem-extensao")).not.toContain("RESUME_IMPORT");
  });

  it("reconhece um currículo, que tem lugar próprio", () => {
    for (const name of ["Currículo Ana.pdf", "CV_2026.docx", "resume-ana.PDF"]) expect(looksLikeResume(name), name).toBe(true);
    for (const name of ["cv.png", "atividades curriculares.pdf", "certificado.pdf"]) expect(looksLikeResume(name), name).toBe(false);
  });

  it("tira só a extensão do nome", () => {
    expect(withoutExtension("Acessibilidade na Web v2.0.pdf")).toBe("Acessibilidade na Web v2.0");
    expect(withoutExtension("Histórico")).toBe("Histórico");
  });
});
