// Converte entidades do perfil em itens de exibição + valores de formulário (serializáveis).
import { formatPeriod, formatDate, toDateInput, toMonthInput } from "@/lib/dates";
import { countryName } from "@/lib/countries";
import { nationalityName } from "@/lib/country-search";
import { languageName } from "@/lib/languages";
import { dict } from "@/modules/resumes/i18n";
import type { ProfileAggregate } from "./aggregate";
import type { CollectionKind } from "./fields";
import {
  CERTIFICATION_KIND_LABELS,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_STATUS_LABELS,
  EXPERIENCE_TYPE_LABELS,
  INSTRUCTION_SCOPE_LABELS,
  PROJECT_KIND_LABELS,
  SHIFT_LABELS,
  SKILL_LEVEL_LABELS,
  SKILL_STATUS_LABELS,
  WORK_AUTH_BASIS_LABELS,
  WORK_MODE_LABELS,
} from "./labels";

export type Tone = "neutral" | "accent" | "blue" | "success" | "warning" | "danger";

export interface EntityItem {
  id: string;
  title: string;
  subtitle?: string;
  /** "mar 2024 – atual" */
  period?: string;
  /** Detalhes curtos, em uma linha só (tipo, modalidade, local…). */
  facts?: string[];
  /** Só o que merece destaque (atual, expirada…). */
  badges?: { label: string; tone: Tone }[];
  body?: string;
  bullets?: string[];
  chips?: string[];
  links?: { label: string; href: string }[];
  values: Record<string, unknown>;
}

function flatTranslations(t: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!t || typeof t !== "object") return out;
  for (const [lang, fields] of Object.entries(t as Record<string, Record<string, unknown>>)) {
    if (!fields || typeof fields !== "object") continue;
    for (const [k, v] of Object.entries(fields)) {
      out[`tr.${lang}.${k}`] = Array.isArray(v) ? v.join("\n") : String(v ?? "");
    }
  }
  return out;
}

/** ["Traduzido: EN, IT"], ou vazio. */
function translated(t: unknown): string[] {
  const langs = t && typeof t === "object" ? Object.keys(t as object) : [];
  return langs.length ? [`Traduzido: ${langs.map((l) => l.toUpperCase()).join(", ")}`] : [];
}

const present = (...parts: (string | null | undefined | false)[]): string[] => parts.filter((v): v is string => Boolean(v));

function links(...pairs: [label: string, href: string | null][]): EntityItem["links"] {
  return pairs.flatMap(([label, href]) => (href ? [{ label, href }] : []));
}

const L = "pt-BR";

/** "Desde …", "Até …" ou "… – …". */
function validity(from: Date | null, until: Date | null): string | undefined {
  if (from && until) return `${formatDate(from)} – ${formatDate(until)}`;
  if (from) return `Desde ${formatDate(from)}`;
  return until ? `Até ${formatDate(until)}` : undefined;
}

/** Tecnologias declaradas primeiro, depois competências vinculadas, sem repetir. */
function uniqueChips(...lists: string[][]): string[] {
  const seen = new Set<string>();
  return lists.flat().filter((v) => {
    const k = v.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function presentCollection(kind: CollectionKind, p: ProfileAggregate): EntityItem[] {
  switch (kind) {
    case "education":
      return p.educations.map((e) => ({
        id: e.id,
        title: e.course ? (e.degree ? `${e.degree} em ${e.course}` : e.course) : (e.degree ?? EDUCATION_LEVEL_LABELS[e.level]),
        subtitle: e.institution,
        period: (e.status === "IN_PROGRESS" && !e.endDate && e.startDate ? `Desde ${formatPeriod(e.startDate, null, false, L)}` : formatPeriod(e.startDate, e.endDate, false, L)) || undefined,
        facts: present(
          EDUCATION_LEVEL_LABELS[e.level],
          e.currentPeriod,
          e.shift && SHIFT_LABELS[e.shift],
          [e.city, e.state].filter(Boolean).join("/"),
          e.countryCode && countryName(e.countryCode),
          ...translated(e.translations),
        ),
        badges:
          e.status === "COMPLETED" ? [] : [{ label: EDUCATION_STATUS_LABELS[e.status], tone: (e.status === "IN_PROGRESS" ? "accent" : "neutral") as Tone }],
        body: e.description ?? undefined,
        bullets: e.highlights,
        values: {
          level: e.level,
          status: e.status,
          institution: e.institution,
          degree: e.degree,
          course: e.course,
          currentPeriod: e.currentPeriod,
          startDate: toMonthInput(e.startDate),
          endDate: toMonthInput(e.endDate),
          shift: e.shift,
          city: e.city,
          state: e.state,
          countryCode: e.countryCode,
          description: e.description,
          highlights: e.highlights,
          ...flatTranslations(e.translations),
        },
      }));
    case "experience":
      return p.experiences.map((e) => ({
        id: e.id,
        title: e.projectName ? `${e.title} — ${e.projectName}` : e.title,
        subtitle: present(e.organization, e.client && `Cliente: ${e.client}`).join(" · "),
        period: formatPeriod(e.startDate, e.endDate, e.isCurrent, L),
        facts: present(EXPERIENCE_TYPE_LABELS[e.type], e.workMode && WORK_MODE_LABELS[e.workMode], e.location, ...translated(e.translations)),
        badges: e.isCurrent ? [{ label: "Atual", tone: "accent" as Tone }] : [],
        links: links(["Ver trabalho", e.url], ["Código", e.repositoryUrl]),
        body: e.description ?? undefined,
        bullets: e.highlights,
        chips: uniqueChips(e.technologies, e.skills.map((s) => s.name)),
        values: {
          type: e.type,
          workMode: e.workMode,
          title: e.title,
          organization: e.organization,
          projectName: e.projectName,
          client: e.client,
          location: e.location,
          startDate: toMonthInput(e.startDate),
          endDate: toMonthInput(e.endDate),
          isCurrent: e.isCurrent,
          description: e.description,
          highlights: e.highlights,
          technologies: e.technologies,
          url: e.url,
          repositoryUrl: e.repositoryUrl,
          skillIds: e.skills.map((s) => s.id),
          ...flatTranslations(e.translations),
        },
      }));
    case "skill":
      return p.skills.map((s) => {
        return {
          id: s.id,
          title: s.name,
          subtitle: s.group ?? dict(L).categories[s.category],
          facts: present(SKILL_STATUS_LABELS[s.status], s.level && SKILL_LEVEL_LABELS[s.level]),
          values: { name: s.name, category: s.category, group: s.group, status: s.status, level: s.level, evidence: s.evidence },
        };
      });
    case "language":
      return p.languages.map((l) => ({
        id: l.id,
        title: languageName(l.language),
        subtitle: l.certificate ?? undefined,
        body: l.notes ?? undefined,
        values: { language: l.language, level: l.level, certificate: l.certificate, notes: l.notes },
      }));
    case "project":
      return p.projects.map((pr) => ({
        id: pr.id,
        title: pr.name,
        subtitle: pr.role ?? undefined,
        period: formatPeriod(pr.startDate, pr.endDate, pr.isOngoing, L) || undefined,
        facts: present(PROJECT_KIND_LABELS[pr.kind], ...translated(pr.translations)),
        badges: [
          ...(pr.isLive ? [{ label: "No ar", tone: "success" as Tone }] : []),
          ...(pr.isOngoing ? [{ label: "Em andamento", tone: "accent" as Tone }] : []),
        ],
        links: links(["Ver projeto", pr.url], ["Código", pr.repositoryUrl]),
        body: pr.description ?? undefined,
        bullets: pr.highlights,
        chips: uniqueChips(pr.technologies, pr.skills.map((s) => s.name)),
        values: {
          name: pr.name,
          kind: pr.kind,
          role: pr.role,
          url: pr.url,
          repositoryUrl: pr.repositoryUrl,
          startDate: toMonthInput(pr.startDate),
          endDate: toMonthInput(pr.endDate),
          isOngoing: pr.isOngoing,
          isLive: pr.isLive,
          description: pr.description,
          highlights: pr.highlights,
          technologies: pr.technologies,
          skillIds: pr.skills.map((s) => s.id),
          ...flatTranslations(pr.translations),
        },
      }));
    case "certification":
      return p.certifications.map((c) => {
        const expired = c.expiryDate ? c.expiryDate < new Date() : false;
        return {
          id: c.id,
          title: c.name,
          subtitle: c.issuer,
          period: c.issueDate ? formatPeriod(c.issueDate, null, false, L) : undefined,
          facts: present(CERTIFICATION_KIND_LABELS[c.kind], c.workloadHours ? `${c.workloadHours} h` : null, ...translated(c.translations)),
          badges: expired ? [{ label: "Expirada", tone: "warning" as Tone }] : [],
          links: links(["Verificar credencial", c.credentialUrl]),
          body: c.description ?? undefined,
          chips: c.skills.map((s) => s.name),
          values: {
            kind: c.kind,
            name: c.name,
            issuer: c.issuer,
            workloadHours: c.workloadHours,
            issueDate: toMonthInput(c.issueDate),
            expiryDate: toMonthInput(c.expiryDate),
            credentialId: c.credentialId,
            credentialUrl: c.credentialUrl,
            description: c.description,
            skillIds: c.skills.map((s) => s.id),
            ...flatTranslations(c.translations),
          },
        };
      });
    case "nationality":
      return p.nationalities.map((n) => ({
        id: n.id,
        title: nationalityName(n.countryCode),
        subtitle: countryName(n.countryCode),
        facts: present(n.hasPassport && "Passaporte", n.hasIdCard && "Identidade", n.recognizedAt && `Reconhecida em ${formatDate(n.recognizedAt)}`),
        badges: n.isPrimary && p.nationalities.length > 1 ? [{ label: "Principal", tone: "accent" as Tone }] : [],
        body: n.notes ?? undefined,
        values: {
          countryCode: n.countryCode,
          recognizedAt: toDateInput(n.recognizedAt),
          isPrimary: n.isPrimary,
          hasPassport: n.hasPassport,
          hasIdCard: n.hasIdCard,
          notes: n.notes,
        },
      }));
    case "workAuthorization":
      return p.workAuthorizations.map((w) => ({
        id: w.id,
        title: countryName(w.countryCode),
        subtitle: WORK_AUTH_BASIS_LABELS[w.basis],
        period: validity(w.validFrom, w.validUntil),
        badges: w.validUntil && w.validUntil < new Date() ? [{ label: "Expirada", tone: "warning" as Tone }] : [],
        body: [w.restrictions, w.notes].filter(Boolean).join(" · ") || undefined,
        values: {
          countryCode: w.countryCode,
          basis: w.basis,
          validFrom: toDateInput(w.validFrom),
          validUntil: toDateInput(w.validUntil),
          restrictions: w.restrictions,
          notes: w.notes,
        },
      }));
    case "instruction":
      return p.instructions.map((i) => ({
        id: i.id,
        title: i.title,
        facts: [INSTRUCTION_SCOPE_LABELS[i.scope]],
        badges: i.isActive ? [] : [{ label: "Desligada", tone: "neutral" as Tone }],
        body: i.content,
        values: { title: i.title, scope: i.scope, content: i.content, isActive: i.isActive },
      }));
  }
}

export function skillOptions(p: ProfileAggregate) {
  return p.skills.map((s) => ({ id: s.id, name: s.name, status: s.status }));
}
