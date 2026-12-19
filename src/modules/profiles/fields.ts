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
  SKILL_STATUS_HELP,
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
  /** País mostrado pela nacionalidade ("Brasileira"). */
  | "nationality"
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
  options?: { value: string; label: string; description?: string }[];
  allowEmpty?: boolean;
  min?: number;
  max?: number;
  /** `chips`: todas as opções à vista; `cards`: com a explicação de cada uma; `scale`: régua de níveis. */
  display?: "chips" | "cards" | "scale";
  /** Só aparece quando outro campo tem este valor. `keep`: continua visível se já houver algo salvo. */
  showWhen?: { field: string; is: string | boolean; keep?: boolean };
  /** Valor inicial de um item novo. */
  initial?: string | boolean;
}

export interface TranslatableSpec {
  name: string;
  label: string;
  type: "text" | "textarea" | "lines";
}

/** Bloco do formulário. Todo campo de `fields` precisa estar em exatamente um bloco (ver fields.test.ts). */
export interface FormGroup {
  title?: string;
  /** Recolhido até ter algo preenchido. O resumo diz o que há dentro. */
  more?: string;
  fields: string[];
}

export interface CollectionSpec {
  kind: CollectionKind;
  title: string;
  singular: string;
  description: string;
  addLabel: string;
  emptyText: string;
  fields: FieldSpec[];
  groups: FormGroup[];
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
    title: "Formação",
    singular: "formação",
    description: "Escola, curso técnico, faculdade, pós e cursos livres.",
    addLabel: "Adicionar formação",
    emptyText: "Onde você estudou ou estuda?",
    fields: [
      { name: "level", label: "Nível", type: "select", required: true, options: options(EDUCATION_LEVEL_LABELS), width: "full" },
      { name: "course", label: "Curso", type: "text", placeholder: "Ex.: Engenharia de Software", width: "full" },
      { name: "institution", label: "Instituição", type: "text", required: true, placeholder: "Ex.: Universidade Federal de Minas Gerais (UFMG)", width: "full" },
      { name: "status", label: "Situação", type: "select", display: "chips", required: true, options: options(EDUCATION_STATUS_LABELS), width: "full" },
      { name: "startDate", label: "Início", type: "month", width: "half" },
      { name: "endDate", label: "Conclusão (ou prevista)", type: "month", width: "half" },
      { name: "currentPeriod", label: "Período atual", type: "text", placeholder: "Ex.: 2º ano, 5º período", width: "full", showWhen: { field: "status", is: "IN_PROGRESS", keep: true } },
      { name: "shift", label: "Turno das aulas", type: "select", display: "chips", options: options(SHIFT_LABELS), allowEmpty: true, width: "full", help: "Ajuda a saber se a jornada de uma vaga cabe na rotina." },
      { name: "degree", label: "Grau", type: "text", placeholder: "Ex.: Bacharelado, Licenciatura, Técnico", width: "full" },
      { name: "highlights", label: "Destaques", type: "lines", placeholder: "Ex.: TCC sobre acessibilidade, nota máxima", width: "full" },
      { name: "description", label: "Descrição", type: "textarea", rows: 3, width: "full" },
      { name: "city", label: "Cidade", type: "text", width: "half" },
      { name: "state", label: "Estado ou região", type: "text", placeholder: "Ex.: MG", width: "half" },
      { name: "countryCode", label: "País", type: "country", allowEmpty: true, width: "full" },
    ],
    groups: [
      { fields: ["level", "course", "institution"] },
      { title: "Situação e período", fields: ["status", "startDate", "endDate", "currentPeriod", "shift"] },
      { more: "Grau, destaques, descrição e cidade", fields: ["degree", "highlights", "description", "city", "state", "countryCode"] },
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
    description: "Empregos, estágios, freelas, voluntariado, extensão, hackathons. Só o que for real.",
    addLabel: "Adicionar experiência",
    emptyText: "O que você já fez?",
    fields: [
      { name: "type", label: "Tipo", type: "select", required: true, options: options(EXPERIENCE_TYPE_LABELS), width: "full" },
      { name: "title", label: "Cargo ou função", type: "text", required: true, placeholder: "Ex.: Desenvolvedor Front-end", width: "full" },
      { name: "organization", label: "Empresa ou instituição", type: "text", required: true, placeholder: "Ex.: Universidade, Associação, nome da empresa", width: "full" },
      { name: "isCurrent", label: "Estou aqui atualmente", type: "checkbox", width: "full" },
      { name: "startDate", label: "Início", type: "month", required: true, width: "half" },
      { name: "endDate", label: "Término", type: "month", width: "half", showWhen: { field: "isCurrent", is: false } },
      { name: "description", label: "Em poucas palavras, o que era", type: "textarea", rows: 3, width: "full" },
      { name: "highlights", label: "O que você realizou", type: "lines", placeholder: "Ex.: Criei o site usado por 300 alunos", help: "Com números e resultados, quando houver.", width: "full" },
      { name: "technologies", label: "Tecnologias", type: "list", placeholder: "Ex.: React, TypeScript", help: "Aperte Enter a cada uma. A ordem é a do currículo.", width: "full" },
      { name: "workMode", label: "Modalidade", type: "select", display: "chips", options: options(WORK_MODE_LABELS), allowEmpty: true, width: "full" },
      { name: "location", label: "Local", type: "text", placeholder: "Cidade, estado ou país", width: "full" },
      { name: "projectName", label: "Projeto ou produto", type: "text", placeholder: "Ex.: Sistema de Gestão Escolar", width: "half" },
      { name: "client", label: "Cliente", type: "text", placeholder: "Se foi para um cliente", width: "half" },
      { name: "url", label: "Link do trabalho", type: "url", placeholder: "site ou demonstração", width: "half" },
      { name: "repositoryUrl", label: "Código (repositório)", type: "url", placeholder: "github.com/…", width: "half" },
      { name: "skillIds", label: "Competências que você usou", type: "skills", width: "full" },
    ],
    groups: [
      { fields: ["type", "title", "organization"] },
      { title: "Período", fields: ["isCurrent", "startDate", "endDate"] },
      { title: "O que você fez", fields: ["description", "highlights", "technologies"] },
      { more: "Modalidade, local, projeto, links e competências", fields: ["workMode", "location", "projectName", "client", "url", "repositoryUrl", "skillIds"] },
    ],
    translatable: [
      { name: "title", label: "Cargo ou função", type: "text" },
      { name: "description", label: "Descrição", type: "textarea" },
      { name: "highlights", label: "Realizações", type: "lines" },
    ],
  },
  skill: {
    kind: "skill",
    title: "Competências",
    singular: "competência",
    description: "O que você sabe fazer, dito com honestidade.",
    addLabel: "Adicionar competência",
    emptyText: "O que você sabe fazer?",
    fields: [
      { name: "name", label: "Competência", type: "text", required: true, placeholder: "Ex.: TypeScript, Excel, Comunicação", width: "full" },
      { name: "category", label: "Categoria", type: "select", required: true, options: options(SKILL_CATEGORY_LABELS), width: "full" },
      {
        name: "status",
        label: "Qual é a sua situação com ela?",
        type: "select",
        display: "cards",
        required: true,
        options: options(SKILL_STATUS_LABELS).map((o) => ({ ...o, description: SKILL_STATUS_HELP[o.value as keyof typeof SKILL_STATUS_HELP] })),
        width: "full",
      },
      {
        name: "evidence",
        label: "O que comprova?",
        type: "textarea",
        rows: 2,
        placeholder: "Ex.: certificado, link de um projeto ou onde você usou",
        help: "Obrigatório para competências comprovadas.",
        width: "full",
        showWhen: { field: "status", is: "PROVEN", keep: true },
      },
      { name: "level", label: "Nível", type: "select", display: "chips", options: options(SKILL_LEVEL_LABELS), allowEmpty: true, width: "full" },
      { name: "group", label: "Grupo no currículo", type: "text", placeholder: "Ex.: Linguagens, Front-end, Ferramentas", help: "As do mesmo grupo aparecem juntas. Vazio, vale a categoria.", width: "full" },
    ],
    groups: [{ fields: ["name", "category"] }, { fields: ["status", "evidence", "level"] }, { more: "Grupo no currículo", fields: ["group"] }],
  },
  language: {
    kind: "language",
    title: "Idiomas",
    singular: "idioma",
    description: "Inclua também a sua língua materna.",
    addLabel: "Adicionar idioma",
    emptyText: "Quais idiomas você fala?",
    fields: [
      { name: "language", label: "Idioma", type: "language", required: true, width: "full" },
      { name: "level", label: "Nível", type: "select", display: "scale", required: true, options: options(LANGUAGE_LEVEL_LABELS), width: "full" },
      { name: "certificate", label: "Certificado", type: "text", placeholder: "Ex.: TOEFL iBT 95 (2025)", width: "full" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
    groups: [{ fields: ["language", "level"] }, { more: "Certificado e observações", fields: ["certificate", "notes"] }],
  },
  project: {
    kind: "project",
    title: "Projetos",
    singular: "projeto",
    description: "Pessoais, acadêmicos, profissionais e de código aberto.",
    addLabel: "Adicionar projeto",
    emptyText: "O que você já construiu?",
    fields: [
      { name: "name", label: "Nome do projeto", type: "text", required: true, width: "full" },
      { name: "kind", label: "Tipo", type: "select", display: "chips", required: true, options: options(PROJECT_KIND_LABELS), width: "full" },
      { name: "role", label: "Seu papel", type: "text", placeholder: "Ex.: Desenvolvedor front-end", width: "full" },
      { name: "description", label: "O que é o projeto", type: "textarea", rows: 3, width: "full" },
      { name: "highlights", label: "Destaques", type: "lines", placeholder: "Ex.: Mais de 1.000 acessos no primeiro mês", width: "full" },
      { name: "technologies", label: "Tecnologias", type: "list", placeholder: "Ex.: Next.js, Three.js", help: "Aperte Enter a cada uma. A ordem é a do currículo.", width: "full" },
      { name: "url", label: "Link do projeto", type: "url", placeholder: "site ou demonstração", width: "half" },
      { name: "repositoryUrl", label: "Código (repositório)", type: "url", placeholder: "github.com/…", width: "half" },
      { name: "isLive", label: "Está no ar, em uso", type: "checkbox", width: "half" },
      { name: "isOngoing", label: "Ainda em andamento", type: "checkbox", width: "half" },
      { name: "startDate", label: "Início", type: "month", width: "half" },
      { name: "endDate", label: "Término", type: "month", width: "half", showWhen: { field: "isOngoing", is: false } },
      { name: "skillIds", label: "Competências envolvidas", type: "skills", width: "full" },
    ],
    groups: [
      { fields: ["name", "kind", "role"] },
      { title: "Sobre o projeto", fields: ["description", "highlights", "technologies"] },
      { title: "Links e período", fields: ["url", "repositoryUrl", "isLive", "isOngoing", "startDate", "endDate"] },
      { more: "Competências envolvidas", fields: ["skillIds"] },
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
    description: "Certificados, cursos complementares, prêmios e olimpíadas.",
    addLabel: "Adicionar certificação",
    emptyText: "Tem algum certificado, curso ou prêmio?",
    fields: [
      { name: "kind", label: "Tipo", type: "select", display: "chips", required: true, options: options(CERTIFICATION_KIND_LABELS), width: "full" },
      { name: "name", label: "Nome", type: "text", required: true, placeholder: "Ex.: AWS Cloud Practitioner", width: "full" },
      { name: "issuer", label: "Quem emitiu", type: "text", required: true, placeholder: "Ex.: Amazon, Alura, Senai", width: "full" },
      { name: "issueDate", label: "Data de emissão", type: "month", width: "half" },
      { name: "workloadHours", label: "Carga horária", type: "number", min: 1, max: 10000, placeholder: "em horas", width: "half" },
      { name: "credentialUrl", label: "Link de verificação", type: "url", width: "half" },
      { name: "credentialId", label: "Código da credencial", type: "text", width: "half" },
      { name: "expiryDate", label: "Validade", type: "month", width: "half" },
      { name: "description", label: "Descrição", type: "textarea", rows: 2, width: "full" },
      { name: "skillIds", label: "Competências que comprova", type: "skills", width: "full" },
    ],
    groups: [
      { fields: ["kind", "name", "issuer", "issueDate", "workloadHours"] },
      { more: "Link, código, validade, descrição e competências", fields: ["credentialUrl", "credentialId", "expiryDate", "description", "skillIds"] },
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
    description: "Suas cidadanias. Com elas, o Farol mostra onde você pode trabalhar sem visto.",
    addLabel: "Adicionar nacionalidade",
    emptyText: "Qual é a sua nacionalidade?",
    fields: [
      { name: "countryCode", label: "Nacionalidade", type: "nationality", required: true, width: "full" },
      { name: "isPrimary", label: "É a principal", type: "checkbox", width: "full" },
      { name: "hasPassport", label: "Tenho passaporte válido", type: "checkbox", width: "full" },
      { name: "hasIdCard", label: "Tenho documento de identidade do país", type: "checkbox", help: "Ex.: RG, carta d'identità", width: "full" },
      { name: "recognizedAt", label: "Reconhecida em", type: "date", help: "Se foi reconhecida depois do nascimento.", width: "full" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
    groups: [{ fields: ["countryCode", "isPrimary", "hasPassport", "hasIdCard"] }, { more: "Data de reconhecimento e observações", fields: ["recognizedAt", "notes"] }],
  },
  workAuthorization: {
    kind: "workAuthorization",
    title: "Vistos e residências",
    singular: "autorização",
    description: "Permissões de trabalho que não vêm de uma cidadania.",
    addLabel: "Adicionar visto",
    emptyText: "Tem visto ou residência em outro país?",
    fields: [
      { name: "countryCode", label: "País", type: "country", required: true, width: "full" },
      { name: "basis", label: "Tipo", type: "select", display: "chips", required: true, options: options(WORK_AUTH_BASIS_LABELS), width: "full" },
      { name: "validFrom", label: "Válida desde", type: "date", width: "half" },
      { name: "validUntil", label: "Válida até", type: "date", width: "half" },
      { name: "restrictions", label: "Restrições", type: "text", placeholder: "Ex.: até 20 h semanais", width: "full" },
      { name: "notes", label: "Observações", type: "text", width: "full" },
    ],
    groups: [{ fields: ["countryCode", "basis", "validFrom", "validUntil"] }, { more: "Restrições e observações", fields: ["restrictions", "notes"] }],
  },
  instruction: {
    kind: "instruction",
    title: "Instruções para a IA",
    singular: "instrução",
    description: "O que a IA deve sempre considerar ao escrever currículos, cartas e respostas por você.",
    addLabel: "Nova instrução",
    emptyText: "Nenhuma instrução ainda",
    fields: [
      { name: "title", label: "Título", type: "text", required: true, placeholder: "Ex.: Interesse em tecnologia", width: "full" },
      { name: "content", label: "O que a IA deve considerar", type: "textarea", required: true, rows: 6, width: "full" },
      { name: "scope", label: "Onde usar", type: "select", display: "chips", required: true, options: options(INSTRUCTION_SCOPE_LABELS), width: "full", initial: "ALL" },
      { name: "isActive", label: "Ativa", type: "checkbox", help: "Desligue para guardar sem usar.", width: "full", initial: true },
    ],
    groups: [{ fields: ["title", "content", "scope", "isActive"] }],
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
