import { describe, expect, it } from "vitest";
import { LEGAL } from "@/modules/eligibility/legal";
import { finishedHighSchool, isEnrolled, schoolingCheck, studiesOf, type Studies } from "@/modules/eligibility/studies";
import { schoolingText } from "@/modules/opportunities/present";
import { internshipSchooling, statedSchooling } from "@/modules/sources/schooling";

const education = (level: string, status = "IN_PROGRESS") => ({ level, status });

describe("escolaridade que o anúncio pede", () => {
  it("lê os níveis que a fonte escreve em campos próprios, do menor ao maior", () => {
    expect(statedSchooling(["Ensino Superior/Graduação Incompleto", "Ensino Superior/Graduação Incompleto"])).toEqual(["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"]);
    expect(statedSchooling(["Ensino Médio Completo", null])).toEqual(["MEDIO:COMPLETED"]);
    expect(statedSchooling(["Ensino Superior Cursando", "Pós Graduação em andamento"])).toEqual(["GRADUACAO:IN_PROGRESS", "POS_GRADUACAO:IN_PROGRESS"]);
    // Trocados pela fonte: a ordem é a dos níveis.
    expect(statedSchooling(["Ensino Técnico Incompleto", "Ensino Médio Incompleto"])).toEqual(["MEDIO:IN_PROGRESS", "TECNICO:IN_PROGRESS"]);
    expect(statedSchooling(["Pós-Doutorado cursando"])).toEqual(["DOUTORADO:COMPLETED"]);
    // Sem dizer se é completo, ou com o mínimo ilegível, o Farol não supõe.
    for (const fields of [["Ensino Médio"], ["Alfabetizado", "Ensino Médio Completo"], [null, "Mestrado Completo"], []]) expect(statedSchooling(fields)).toEqual([]);
  });

  it("no título de um estágio, o nível é sempre um curso em andamento", () => {
    const levels = (title: string) => internshipSchooling(title).map((code) => code.split(":")[0]);
    expect(internshipSchooling("Estágio de Nível Superior em Direito")).toEqual(["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"]);
    expect(levels("Estágio Técnico em Edificações")).toEqual(["TECNICO", "TECNICO"]);
    expect(levels("Estágio - Superior ou Técnico em Administração")).toEqual(["TECNICO", "GRADUACAO"]);
    expect(levels("Estagiário (Ensino Médio)")).toEqual(["MEDIO", "MEDIO"]);
    expect(levels("Estágio em Pós-graduação - Jurídico")).toEqual(["POS_GRADUACAO", "POS_GRADUACAO"]);
    // Aqui o nível é o dos alunos, ou não está no título.
    for (const title of ["Estágio em Pedagogia - Ensino Médio", "Monitor de Ensino Fundamental", "Estágio em Marketing", "Estágio Suporte Técnico"]) expect(internshipSchooling(title)).toEqual([]);
  });

  it("escreve o que foi pedido", () => {
    expect(schoolingText(["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"])).toBe("Ensino superior em andamento");
    expect(schoolingText(["POS_GRADUACAO:COMPLETED"])).toBe("Pós-graduação completa");
    expect(schoolingText(["MEDIO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"])).toBe("Do ensino médio ao ensino superior, em andamento");
    expect(schoolingText(["MEDIO:COMPLETED", "POS_GRADUACAO:COMPLETED"])).toBe("Do ensino médio completo à pós-graduação completa");
    expect(schoolingText([])).toBe("");
  });
});

describe("formação do perfil", () => {
  it("reúne os cursos em andamento e o maior nível concluído, dito ou implícito", () => {
    expect(studiesOf([education("GRADUACAO")])).toEqual({ current: ["GRADUACAO"], done: "MEDIO" });
    expect(studiesOf([education("TECNICO"), education("MEDIO")])).toEqual({ current: ["MEDIO", "TECNICO"], done: "FUNDAMENTAL" });
    expect(studiesOf([education("TECNOLOGO", "COMPLETED"), education("POS_GRADUACAO")])).toEqual({ current: ["POS_GRADUACAO"], done: "GRADUACAO" });
    // Quem parou a faculdade já tinha o ensino médio; quem só planeja um curso ainda não tem nada dele.
    expect(studiesOf([education("GRADUACAO", "INTERRUPTED"), education("MESTRADO", "PLANNED")])).toEqual({ current: [], done: "MEDIO" });
  });

  it("cursos livres não contam: sem formação regular, nada se conclui", () => {
    const none = studiesOf([education("CURSO_LIVRE", "COMPLETED"), education("OUTRO")]);
    expect(none).toBeNull();
    expect([isEnrolled(none), finishedHighSchool(none)]).toEqual([null, false]);
    expect([isEnrolled(studiesOf([education("MEDIO")])), finishedHighSchool(studiesOf([education("MEDIO")]))]).toEqual([true, false]);
    expect([isEnrolled(studiesOf([education("TECNICO", "COMPLETED")])), finishedHighSchool(studiesOf([education("TECNICO", "COMPLETED")]))]).toEqual([false, true]);
  });
});

describe("a formação atende à vaga?", () => {
  const HIGH: Studies = { current: ["MEDIO"], done: "FUNDAMENTAL" };
  const TECHNICAL: Studies = { current: ["TECNICO"], done: "FUNDAMENTAL" };
  const COLLEGE: Studies = { current: ["GRADUACAO"], done: "MEDIO" };
  const GRADUATE: Studies = { current: [], done: "GRADUACAO" };
  const status = (codes: string[], category: Parameters<typeof schoolingCheck>[1], studies: Studies | null) => schoolingCheck(codes, category, studies)?.status;

  it("estágio: vale o curso de agora, dentro do que a vaga aceita, e não o que já terminou", () => {
    const college = ["GRADUACAO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"];
    expect([HIGH, COLLEGE, GRADUATE].map((s) => status(college, "INTERNSHIP", s))).toEqual(["INELIGIBLE", "ELIGIBLE", "INELIGIBLE"]);
    expect([HIGH, TECHNICAL, COLLEGE].map((s) => status(["MEDIO:IN_PROGRESS", "MEDIO:IN_PROGRESS"], "INTERNSHIP", s))).toEqual(["ELIGIBLE", "ELIGIBLE", "INELIGIBLE"]);
    expect([HIGH, TECHNICAL, COLLEGE].map((s) => status(["TECNICO:IN_PROGRESS", "GRADUACAO:IN_PROGRESS"], "INTERNSHIP", s))).toEqual(["INELIGIBLE", "ELIGIBLE", "ELIGIBLE"]);
    // Sem nível máximo, quem está mais adiante também serve; "médio completo" é para quem já passou dele.
    expect(status(["MEDIO:IN_PROGRESS"], "INTERNSHIP", COLLEGE)).toBe("ELIGIBLE");
    expect([HIGH, COLLEGE].map((s) => status(["MEDIO:COMPLETED", "GRADUACAO:IN_PROGRESS"], "INTERNSHIP", s))).toEqual(["INELIGIBLE", "ELIGIBLE"]);
    // Quem terminou o médio e faz o técnico não está mais no ensino médio.
    expect(status(["MEDIO:IN_PROGRESS", "MEDIO:IN_PROGRESS"], "INTERNSHIP", { current: ["TECNICO"], done: "MEDIO" })).toBe("INELIGIBLE");
    expect(schoolingCheck(college, "INTERNSHIP", HIGH)).toEqual({
      kind: "education",
      status: "INELIGIBLE",
      title: "Pede ensino superior em andamento",
      detail: "O perfil tem ensino médio em andamento. O estágio faz parte de um curso, que precisa ser do nível que a vaga aceita.",
      legalBasis: [LEGAL.LEI_ESTAGIO],
    });
  });

  it("emprego e bolsa: ter estudado mais não impede, e quem está terminando confirma com a vaga", () => {
    const degree = ["GRADUACAO:COMPLETED"];
    expect([HIGH, COLLEGE, GRADUATE].map((s) => status(degree, "EMPLOYMENT", s))).toEqual(["INELIGIBLE", "CONDITIONAL", "ELIGIBLE"]);
    expect(status(["MEDIO:COMPLETED", "TECNICO:COMPLETED"], "EMPLOYMENT", GRADUATE)).toBe("ELIGIBLE");
    expect(status(["GRADUACAO:IN_PROGRESS"], "TRAINEE", COLLEGE)).toBe("ELIGIBLE");
    expect(status(["DOUTORADO:COMPLETED"], "SCHOLARSHIP", GRADUATE)).toBe("INELIGIBLE");
    expect(schoolingCheck(degree, "EMPLOYMENT", COLLEGE)?.detail).toBe("O perfil tem ensino superior em andamento. Confirme se a vaga aceita quem ainda não terminou.");
    expect(schoolingCheck(degree, "EMPLOYMENT", GRADUATE)?.detail).toBe("A vaga pede ensino superior completo, e o perfil tem ensino superior completo.");
  });

  it("aprendiz: quem já passou da etapa pedida confirma se a vaga aceita", () => {
    const codes = ["FUNDAMENTAL:COMPLETED", "MEDIO:IN_PROGRESS"];
    expect([HIGH, COLLEGE].map((s) => status(codes, "APPRENTICESHIP", s))).toEqual(["ELIGIBLE", "CONDITIONAL"]);
    expect(schoolingCheck(codes, "APPRENTICESHIP", COLLEGE)?.title).toBe("Pede escolaridade do ensino fundamental completo ao ensino médio em andamento");
  });

  it("sem formação no perfil, falta informação; sem nada no anúncio, não há o que conferir", () => {
    expect(schoolingCheck(["MEDIO:COMPLETED"], "EMPLOYMENT", null)).toMatchObject({ kind: "profile", status: "UNKNOWN", title: "Formação não informada" });
    expect(schoolingCheck([], "INTERNSHIP", null)).toBeNull();
    expect(schoolingCheck(["ALGO:NOVO"], "INTERNSHIP", COLLEGE)).toBeNull();
  });
});
