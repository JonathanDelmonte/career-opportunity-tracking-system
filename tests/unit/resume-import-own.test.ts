import { describe, expect, it } from "vitest";
import { RESUME_LOCALE_VALUES } from "@/lib/languages";
import { RESUME_TEMPLATES, type ResumeTemplateKey } from "@/modules/resumes/config";
import { extractResumeText } from "@/modules/resumes/import/extract";
import { parseResumeText, type ParsedResume } from "@/modules/resumes/import/parse";
import { buildResumeModel, type ResumeSource } from "@/modules/resumes/model";
import { renderResumeDocx } from "@/modules/resumes/render-docx";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { randomResume } from "./fixtures/resume-random";
import { RESUME_SOURCE } from "./fixtures/resume-source";

/** O Farol gera o currículo e lê de volta: nada pode trocar de lugar nem se perder. */

type Format = "PDF" | "Word";
const FORMATS: Format[] = ["PDF", "Word"];

async function roundTrip(source: ResumeSource, template: ResumeTemplateKey, format: Format, language = "pt-BR"): Promise<ParsedResume> {
  const model = buildResumeModel(source, null, language);
  const file = format === "PDF" ? await renderResumePdf(model, template) : await renderResumeDocx(model, template);
  return parseResumeText((await extractResumeText(Buffer.from(file))).text);
}

const month = (d: Date | null) => d?.toISOString().slice(0, 7) ?? "";
/** Endereço sem o que muda de um modelo para outro: "https://" e a barra do fim. */
const url = (u: string | null) => (u ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

/** O que cada modelo escreve no papel, e que por isso tem de voltar igual. */
function written(source: ResumeSource, template: ResumeTemplateKey) {
  const isProfessional = template === "PROFESSIONAL";
  const of = (type: string) => source.experiences.filter((e) => e.type === type);
  const jobs = source.experiences.filter((e) => e.type !== "EXTRACURRICULAR" && e.type !== "VOLUNTEER");
  const sameIssuer = (issuer: string | null) => source.certifications.filter((c) => issuer && c.issuer === issuer);
  // No Profissional, os certificados do mesmo emissor dividem uma linha, sem a data; as horas não aparecem.
  const isGrouped = (issuer: string | null) => isProfessional && sameIssuer(issuer).length > 1;
  const certifications = source.certifications.flatMap((c, i, all) => (!isGrouped(c.issuer) ? [c] : all.findIndex((o) => o.issuer === c.issuer) === i ? sameIssuer(c.issuer) : []));

  return {
    experiences: [...jobs, ...of("EXTRACURRICULAR"), ...of("VOLUNTEER")].map((e) => ({
      // A atividade sai numa linha, sem a organização: a revisão sugere o nome dela.
      type: e.type, title: e.title, organization: isProfessional && e.type === "EXTRACURRICULAR" ? e.title : e.organization, projectName: e.projectName ?? "", client: e.client ?? "", location: e.location ?? "",
      startDate: month(e.startDate), endDate: month(e.endDate), isCurrent: e.isCurrent, description: e.description ?? "", highlights: e.highlights, technologies: e.technologies, url: url(e.url),
    })),
    projects: source.projects.map((p) => ({
      name: p.name, role: p.role ?? "", url: url(p.url), repositoryUrl: url(p.repositoryUrl), startDate: month(p.startDate), endDate: month(p.endDate), isOngoing: p.isOngoing, isLive: p.isLive,
      description: p.description ?? "", highlights: p.highlights, technologies: p.technologies,
    })),
    education: source.educations.map((e) => ({
      institution: e.institution, level: e.level, degree: e.degree, course: e.course, status: e.status, currentPeriod: e.currentPeriod ?? "",
      // Do curso terminado, o Profissional só escreve quando acabou.
      startDate: isProfessional && e.status === "COMPLETED" ? "" : month(e.startDate), endDate: month(e.endDate), city: e.city ?? "", state: e.state ?? "", description: e.description ?? "",
    })),
    certifications: certifications.map((c) => ({
      // Sem emissor no papel, a leitura pode sugerir um pelo nome do curso.
      name: c.name, issuer: (c.issuer ?? expect.any(String)) as string, issueDate: isGrouped(c.issuer) ? "" : month(c.issueDate), workloadHours: isProfessional ? null : c.workloadHours, credentialUrl: url(c.credentialUrl), description: c.description ?? "",
    })),
  };
}

function read(r: ParsedResume): ReturnType<typeof written> {
  return {
    experiences: r.experiences.map(({ type, title, organization, projectName, client, location, startDate, endDate, isCurrent, description, highlights, technologies, url: site }) => ({
      type, title, organization, projectName, client, location, startDate, endDate, isCurrent, description, highlights, technologies, url: url(site),
    })),
    projects: r.projects.map(({ name, role, url: site, repositoryUrl, startDate, endDate, isOngoing, isLive, description, highlights, technologies }) => ({
      name, role, url: url(site), repositoryUrl: url(repositoryUrl), startDate, endDate, isOngoing, isLive, description, highlights, technologies,
    })),
    education: r.education.map(({ institution, level, degree, course, status, currentPeriod, startDate, endDate, city, state, description }) => ({ institution, level, degree, course, status, currentPeriod, startDate, endDate, city, state, description })),
    certifications: r.certifications.map(({ name, issuer, issueDate, workloadHours, credentialUrl, description }) => ({ name, issuer, issueDate, workloadHours, credentialUrl: url(credentialUrl), description })),
  };
}

const languages = (list: { language: string; level: string }[]) => list.map((l) => [l.language, l.level]);

describe("ler de volta o currículo que o próprio Farol gerou", () => {
  describe.each(RESUME_TEMPLATES)("modelo %s", (template) => {
    it.each(FORMATS)("%s: cada informação volta para o seu lugar", async (format) => {
      const r = await roundTrip(RESUME_SOURCE, template, format);
      expect(read(r)).toEqual(written(RESUME_SOURCE, template));
      const { fullName, headline, summary, city, state, phone, contactEmail, linkedinUrl, githubUrl, websiteUrl } = r.personal;
      const p = RESUME_SOURCE.personal!;
      expect({ fullName, headline, summary, city, state, phone, contactEmail }).toEqual({
        fullName: p.fullName, headline: p.headline, summary: p.summary, city: p.city, state: p.state, phone: p.phone, contactEmail: p.contactEmail,
      });
      expect([linkedinUrl, githubUrl, websiteUrl].map(url)).toEqual([p.linkedinUrl, p.githubUrl, p.websiteUrl].map(url));
      expect(r.skills.map((s) => [s.name, s.status])).toEqual(RESUME_SOURCE.skills.map((s) => [s.name, s.status === "LEARNING" ? "LEARNING" : "PRACTICED"]));
      expect(languages(r.languages)).toEqual(languages(RESUME_SOURCE.languages));
      expect(r.unclassified).toEqual([]);
    });

    it("trinta currículos sorteados: nenhum campo troca de lugar", async () => {
      for (let seed = 1; seed <= 30; seed++) {
        const source = randomResume(seed);
        const r = await roundTrip(source, template, seed % 5 ? "PDF" : "Word");
        expect({ seed, ...read(r), rest: r.unclassified }).toEqual({ seed, ...written(source, template), rest: [] });
        // O Profissional escreve o título todo em maiúsculas.
        const { fullName, headline, summary } = r.personal;
        const p = source.personal!;
        expect({ seed, fullName, headline: headline.toLowerCase(), summary }).toEqual({ seed, fullName: p.fullName, headline: p.headline?.toLowerCase() ?? "", summary: p.summary ?? "" });
        expect({ seed, skills: r.skills.map((s) => s.name).sort() }).toEqual({ seed, skills: source.skills.map((s) => s.name).sort() });
      }
    });
  });

  it.each(RESUME_LOCALE_VALUES.filter((l) => l !== "pt-BR"))("os títulos, as datas e os rótulos em %s também são reconhecidos", async (language) => {
    for (const template of RESUME_TEMPLATES) {
      const r = await roundTrip(RESUME_SOURCE, template, "PDF", language);
      const w = written(RESUME_SOURCE, template);
      // "5º semestre" é texto da pessoa, em português: o currículo em outro idioma não o imprime.
      expect({ template, ...read(r) }).toEqual({ template, ...w, education: w.education.map((e) => ({ ...e, currentPeriod: "" })) });
      expect(languages(r.languages)).toEqual(languages(RESUME_SOURCE.languages));
      expect({ template, rest: r.unclassified }).toEqual({ template, rest: [] });
    }
  });
});
