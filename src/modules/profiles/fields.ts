// Especificação declarativa dos formulários de coleções do perfil.
// Usada pelo cliente (renderização) e pelo servidor (leitura do FormData) — sem dependências de servidor.
import {
  CERTIFICATION_KIND_LABELS,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_STATUS_LABELS,
  EXPERIENCE_TYPE_LABELS,
  INSTRUCTION_SCOPE_LABELS,
  LANGUAGE_LEVEL_LABELS,
  PROJECT_KIND_LABELS,
  SHIFT_LABELS,
  SKILL_CATEGORY_LABELS,
  SKILL_LEVEL_LABELS,
  SKILL_STATUS_LABELS,
  WORK_AUTH_BASIS_LABELS,
  WORK_MODE_LABELS,
  options,
} from "./labels";

export type FieldType =
  | "text"
  | "url"
  | "textarea"
  | "lines"
  | "select"
  | "month"
  | "date"
  | "checkbox"
  | "number"
  | "skills"
  | "country"
  | "language"
  /** Lista curta separada por vírgulas (ex.: tecnologias). */
  | "list";

export interface FieldSpec {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  placeholder?: string;
  help?: string;
  width?: "full" | "half" | "third";
  rows?: number;
  options?: { value: string; label: string }[];
  allowEmpty?: boolean;
  min?: number;
  max?: number;
}

export interface TranslatableSpec {
  name: string;
  label: string;
  type: "text" | "textarea" | "lines";
}

export interface CollectionSpec {
  kind: CollectionKind;
  title: string;
  singular: string;
  description: string;
  addLabel: string;
  emptyText: string;
  fields: FieldSpec[];
  translatable?: TranslatableSpec[];
}

export const COLLECTION_KINDS = [
  "education",
  "experience",
  "skill",
  "language",
  "project",
  "certification",
  "nationality",
  "workAuthorization",
  "instruction",
] as const;
export type CollectionKind = (typeof COLLECTION_KINDS)[number];

export const COLLECTIONS: Record<CollectionKind, CollectionSpec> = {
  education: {
    kind: "education",
    title: "Formação acadêmica",
    singular: "formação",
    description: "Ensino médio, técnico, graduação, pós e cursos livres. O turno ajuda a avaliar compatibilidade de jornada.",
    addLabel: "Adicionar formação",
    emptyText: "Nenhuma formação cadastrada.",
    fields: [
      { name: "level", label: "Nível", type: "select", required: true, options: options(EDUCATION_LEVEL_LABELS), width: "half" },
      { name: "status", label: "Situação", type: "select", required: true, options: options(EDUCATION_STATUS_LABELS), width: "half" },
      { name: "institution", label: "Instituição", type: "text", required: true, placeholder: "Ex.: Universidade Federal de Minas Gerais (UFMG)", width: "full" },
      { name: "degree", label: "Grau", type: "text", placeholder: "Ex.: Bacharelado, Licenciatura, Técnico", width: "third" },
      { name: "course", label: "Curso", type: "text", placeholder: "Ex.: Engenharia de Software · Ensino Médio", width: "third" },
      { name: "currentPeriod", label: "Período atual", type: "text", placeholder: "Ex.: 2º ano · 5º período", width: "third" },
      { name: "startDate", label: "Início", type: "month", width: "third" },
      { name: "endDate", label: "Conclusão (ou prevista)", type: "month", width: "third" },
      { name: "shift", label: "Turno", type: "select", options: options(SHIFT_LABELS), allowEmpty: true, width: "third" },
      { name: "city", label: "Cidade", type: "text", width: "third" },
      { name: "state", label: "Estado / região", type: "text", placeholder: "Ex.: MG", width: "third" },
      { name: "countryCode", label: "País", type: "country", allowEmpty: true, width: "third" },
      { name: "description", label: "Descrição", type: "textarea", rows: 3, width: "full" },
      { name: "highlights", label: "Destaques", type: "lines", help: "Um por linha: TCC, disciplinas relevantes, prêmios, média.", width: "full" },
    ],
    translatable: [
      { name: "degree", label: "Grau", type: "text" },
      { name: "course", label: "Curso", type: "text" },
      { name: "description", label: "Descrição", type: "textarea" },
      { name: "highlights", label: "Destaques", type: "lines" },
    ],
  },
  experience: {
    kind: "experience",
    title: "Experiências",
    singular: "experiência",
    description: "Empregos, estágios, projetos de extensão, freelas, voluntariado e atividades como hackathons e programas — apenas experiências reais.",
    addLabel: "Adicionar experiência",
    emptyText: "Nenhuma experiência cadastrada.",
    fields: [
      { name: "type", label: "Tipo", type: "select", required: true, options: options(EXPERIENCE_TYPE_LABELS), width: "half" },
      { name: "workMode", label: "Modalidade", type: "select", options: options(WORK_MODE_LABELS), allowEmpty: true, width: "half" },
      { name: "title", label: "Cargo / função / atividade", type: "text", required: true, placeholder: "Ex.: Desenvolvedor Front-end · Hackathon Cidade 2026", width: "half" },
      { name: "organization", label: "Organização / instituição", type: "text", required: true, placeholder: "Ex.: Universidade · Associação organizadora", width: "half" },
      { name: "projectName", label: "Projeto / produto", type: "text", placeholder: "Ex.: Sistema de Gestão Escolar", width: "half" },
      { name: "client", label: "Cliente", type: "text", placeholder: "Se atendeu um cliente específico", width: "half" },
      { name: "location", label: "Local", type: "text", placeholder: "Cidade, UF ou país", width: "full" },
      { name: "startDate", label: "Início", type: "month", required: true, width: "third" },
      { name: "endDate", label: "Término", type: "month", width: "third" },
      { name: "isCurrent", label: "Atual", type: "checkbox", help: "Ainda estou nesta posição", width: "third" },
      { name: "description", label: "Descrição", type: "textarea", rows: 3, width: "full" },
      { name: "highlights", label: "Realizações", type: "lines", help: "Uma por linha, com resultados concretos quando possível.", width: "full" },
      { name: "technologies", label: "Tecnologias", type: "list", placeholder: "Next.js, React, TypeScript", help: "Separadas por vírgula, na ordem em que devem aparecer.", width: "full" },
      { name: "url", label: "Link (site ou demonstração)", type: "url", width: "half" },
      { name: "repositoryUrl", label: "Repositório", type: "url", width: "half" },
      { name: "skillIds", label: "Competências utilizadas", type: "skills", width: "full" },
    ],
    translatable: [
      { name: "title", label: "Cargo / função", type: "text" },
      { name: "description", label: "Descrição", type: "textarea" },
      { name: "highlights", label: "Realizações", type: "lines" },
    ],
  },
  skill: {
    kind: "skill",
    title: "Competências",
    singular: "competência",
    description: "Classifique cada competência com honestidade: comprovada, praticada ou em desenvolvimento.",
    addLabel: "Adicionar competência",
    emptyText: "Nenhuma competência cadastrada.",
    fields: [
      { name: "name", label: "Nome", type: "text", required: true, placeholder: "Ex.: TypeScript, Excel, Comunicação", width: "half" },
      { name: "category", label: "Categoria", type: "select", required: true, options: options(SKILL_CATEGORY_LABELS), width: "half" },
      { name: "group", label: "Grupo no currículo", type: "text", placeholder: "Ex.: Linguagens, Front-end, Ferramentas & Práticas", help: "Competências do mesmo grupo aparecem juntas; vazio usa a categoria.", width: "full" },
      { name: "status", label: "Situação", type: "select", required: true, options: options(SKILL_STATUS_LABELS), width: "half" },
      { name: "level", label: "Nível", type: "select", options: options(SKILL_LEVEL_LABELS), allowEmpty: true, width: "half" },
      { name: "evidence", label: "Evidência", type: "textarea", rows: 2, help: "Obrigatória para competências comprovadas: link, certificado, projeto ou experiência.", width: "full" },
    ],
  },
  language: {
    kind: "language",
    title: "Idiomas",
    singular: "idioma",
    description: "Use a escala do Quadro Europeu (CEFR). Cidadania não implica domínio do idioma local.",
    addLabel: "Adicionar idioma",
    emptyText: "Nenhum idioma cadastrado.",
    fields: [
      { name: "language", label: "Idioma", type: "language", required: true, width: "half" },
      { name: "level", label: "Nível", type: "select", required: true, options: options(LANGUAGE_LEVEL_LABELS), width: "half" },
      { name: "certificate", label: "Certificado", type: "text", placeholder: "Ex.: TOEFL iBT 95 (2025)", width: "full" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
  },
  project: {
    kind: "project",
    title: "Projetos",
    singular: "projeto",
    description: "Projetos pessoais, acadêmicos, profissionais e de código aberto.",
    addLabel: "Adicionar projeto",
    emptyText: "Nenhum projeto cadastrado.",
    fields: [
      { name: "name", label: "Nome", type: "text", required: true, width: "half" },
      { name: "kind", label: "Tipo", type: "select", required: true, options: options(PROJECT_KIND_LABELS), width: "half" },
      { name: "role", label: "Seu papel", type: "text", placeholder: "Ex.: Desenvolvedor front-end", width: "full" },
      { name: "url", label: "Link (site ou demonstração)", type: "url", width: "half" },
      { name: "repositoryUrl", label: "Repositório", type: "url", width: "half" },
      { name: "startDate", label: "Início", type: "month", width: "third" },
      { name: "endDate", label: "Término", type: "month", width: "third" },
      { name: "isOngoing", label: "Em andamento", type: "checkbox", width: "third" },
      { name: "isLive", label: "Em produção", type: "checkbox", help: "Publicado e em uso (ex.: site no ar para um cliente)", width: "full" },
      { name: "description", label: "Descrição", type: "textarea", rows: 3, width: "full" },
      { name: "highlights", label: "Destaques", type: "lines", width: "full" },
      { name: "technologies", label: "Tecnologias", type: "list", placeholder: "Next.js, React, Three.js", help: "Separadas por vírgula, na ordem em que devem aparecer.", width: "full" },
      { name: "skillIds", label: "Competências envolvidas", type: "skills", width: "full" },
    ],
    translatable: [
      { name: "role", label: "Seu papel", type: "text" },
      { name: "description", label: "Descrição", type: "textarea" },
      { name: "highlights", label: "Destaques", type: "lines" },
    ],
  },
  certification: {
    kind: "certification",
    title: "Certificações e cursos",
    singular: "certificação ou curso",
    description: "Certificações, cursos complementares, prêmios e competições.",
    addLabel: "Adicionar certificação ou curso",
    emptyText: "Nenhuma certificação ou curso cadastrado.",
    fields: [
      { name: "kind", label: "Tipo", type: "select", required: true, options: options(CERTIFICATION_KIND_LABELS), width: "half" },
      { name: "name", label: "Nome", type: "text", required: true, width: "half" },
      { name: "issuer", label: "Emissor / instituição", type: "text", required: true, width: "half" },
      { name: "workloadHours", label: "Carga horária (h)", type: "number", min: 1, max: 10000, width: "half" },
      { name: "issueDate", label: "Emissão", type: "month", width: "half" },
      { name: "expiryDate", label: "Validade", type: "month", width: "half" },
      { name: "credentialId", label: "ID da credencial", type: "text", width: "half" },
      { name: "credentialUrl", label: "Link de verificação", type: "url", width: "half" },
      { name: "description", label: "Descrição", type: "textarea", rows: 2, width: "full" },
      { name: "skillIds", label: "Competências comprovadas", type: "skills", width: "full" },
    ],
    translatable: [
      { name: "name", label: "Nome", type: "text" },
      { name: "description", label: "Descrição", type: "textarea" },
    ],
  },
  nationality: {
    kind: "nationality",
    title: "Nacionalidades",
    singular: "nacionalidade",
    description: "Cidadanias reconhecidas. Os direitos de trabalho decorrentes são calculados automaticamente.",
    addLabel: "Adicionar nacionalidade",
    emptyText: "Nenhuma nacionalidade cadastrada.",
    fields: [
      { name: "countryCode", label: "País", type: "country", required: true, width: "half" },
      { name: "recognizedAt", label: "Reconhecida em", type: "date", width: "half" },
      { name: "isPrimary", label: "Principal", type: "checkbox", width: "third" },
      { name: "hasPassport", label: "Passaporte", type: "checkbox", help: "Possui passaporte válido", width: "third" },
      { name: "hasIdCard", label: "Documento de identidade", type: "checkbox", help: "Ex.: carta d'identità", width: "third" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
  },
  workAuthorization: {
    kind: "workAuthorization",
    title: "Autorizações de trabalho declaradas",
    singular: "autorização",
    description: "Vistos e residências que não decorrem de cidadania.",
    addLabel: "Adicionar autorização",
    emptyText: "Nenhuma autorização declarada.",
    fields: [
      { name: "countryCode", label: "País", type: "country", required: true, width: "half" },
      { name: "basis", label: "Tipo", type: "select", required: true, options: options(WORK_AUTH_BASIS_LABELS), width: "half" },
      { name: "validFrom", label: "Válida desde", type: "date", width: "half" },
      { name: "validUntil", label: "Válida até", type: "date", width: "half" },
      { name: "restrictions", label: "Restrições", type: "text", placeholder: "Ex.: até 20 h semanais", width: "full" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
  },
  instruction: {
    kind: "instruction",
    title: "Instruções permanentes",
    singular: "instrução",
    description: "Orientações que a IA deverá considerar ao preparar currículos, cartas e respostas (fase 3).",
    addLabel: "Adicionar instrução",
    emptyText: "Nenhuma instrução cadastrada.",
    fields: [
      { name: "title", label: "Título", type: "text", required: true, placeholder: "Ex.: Interesse em tecnologia", width: "half" },
      { name: "scope", label: "Aplicar em", type: "select", required: true, options: options(INSTRUCTION_SCOPE_LABELS), width: "half" },
      { name: "content", label: "Instrução", type: "textarea", required: true, rows: 5, width: "full" },
      { name: "isActive", label: "Ativa", type: "checkbox", width: "full" },
    ],
  },
};

/** "React, Next.js; Tailwind" → ["React", "Next.js", "Tailwind"] (sem vazios nem repetidos). */
export function splitList(s: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of s.split(/[,;\n]/)) {
    const v = part.replace(/\s+/g, " ").trim();
    const key = v.toLowerCase();
    if (v && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/** Lê os valores brutos de um FormData conforme a especificação (servidor e testes). */
export function readFields(fd: FormData, fields: FieldSpec[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const raw = fd.get(f.name);
    const s = typeof raw === "string" ? raw.trim() : "";
    switch (f.type) {
      case "checkbox":
        out[f.name] = raw === "on" || raw === "true";
        break;
      case "lines":
        out[f.name] = s
          .split(/\r?\n/)
          .map((l) => l.replace(/^\s*[-•*▪●]\s*/, "").trim())
          .filter(Boolean);
        break;
      case "skills":
        out[f.name] = fd.getAll(f.name).filter((v): v is string => typeof v === "string" && v.length > 0);
        break;
      case "list":
        out[f.name] = splitList(s);
        break;
      case "number":
        out[f.name] = s === "" ? null : Number(s.replace(",", "."));
        break;
      default:
        out[f.name] = s === "" ? null : s;
    }
  }
  return out;
}

/** Campos de tradução enviados como `tr.<idioma>.<campo>`. */
export function readTranslations(
  fd: FormData,
  translatable: TranslatableSpec[] | undefined,
  langs: readonly string[],
): Record<string, Record<string, string | string[]>> | null {
  if (!translatable?.length) return null;
  const out: Record<string, Record<string, string | string[]>> = {};
  for (const lang of langs) {
    for (const t of translatable) {
      const raw = fd.get(`tr.${lang}.${t.name}`);
      const s = typeof raw === "string" ? raw.trim() : "";
      if (!s) continue;
      (out[lang] ??= {})[t.name] =
        t.type === "lines"
          ? s
              .split(/\r?\n/)
              .map((l) => l.replace(/^\s*[-•*▪●]\s*/, "").trim())
              .filter(Boolean)
          : s;
    }
  }
  return Object.keys(out).length ? out : null;
}
