import { fold } from "./dates";

const norm = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Chaves de comparação para detectar itens importados que já existem no perfil. */
export const importKey = {
  experience: (title: string, organization: string, start: string) => `exp|${norm(title)}|${norm(organization)}|${start}`,
  education: (institution: string, course: string) => `edu|${norm(institution)}|${norm(course)}`,
  project: (name: string) => `prj|${norm(name)}`,
  certification: (name: string, issuer: string) => `crt|${norm(name)}|${norm(issuer)}`,
};
