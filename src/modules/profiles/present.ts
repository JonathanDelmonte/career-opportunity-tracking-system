// Converte entidades do perfil em itens de exibição + valores de formulário (serializáveis).
import { formatPeriod, formatDate, toDateInput, toMonthInput } from "@/lib/dates";
import { countryName } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import type { ProfileAggregate } from "./aggregate";
import type { CollectionKind } from "./fields";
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
} from "./labels";

export type Tone = "neutral" | "accent" | "blue" | "success" | "warning" | "danger";

export interface EntityItem {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  badges?: { label: string; tone: Tone }[];
  body?: string;
  bullets?: string[];
  chips?: string[];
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

function translatedLangs(t: unknown): string[] {
  return t && typeof t === "object" ? Object.keys(t as object) : [];
}

const L = "pt-BR";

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
        subtitle: [e.institution, [e.city, e.state].filter(Boolean).join("/") || null, e.countryCode ? countryName(e.countryCode) : null]
          .filter(Boolean)
          .join(" · "),
        meta: formatPeriod(e.startDate, e.endDate, false, L) || undefined,
        badges: [
          { label: EDUCATION_LEVEL_LABELS[e.level], tone: "neutral" as Tone },
          { label: EDUCATION_STATUS_LABELS[e.status], tone: (e.status === "IN_PROGRESS" ? "accent" : "neutral") as Tone },
          ...(e.shift ? [{ label: SHIFT_LABELS[e.shift], tone: "neutral" as Tone }] : []),
          ...translatedLangs(e.translations).map((l) => ({ label: l.toUpperCase(), tone: "blue" as Tone })),
        ],
        body: e.currentPeriod ? `Período atual: ${e.currentPeriod}` : (e.description ?? undefined),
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
        subtitle: [e.organization, e.client ? `Cliente: ${e.client}` : null, e.location].filter(Boolean).join(" · "),
        meta: formatPeriod(e.startDate, e.endDate, e.isCurrent, L),
        badges: [
          { label: EXPERIENCE_TYPE_LABELS[e.type], tone: "neutral" as Tone },
          ...(e.workMode ? [{ label: WORK_MODE_LABELS[e.workMode], tone: "neutral" as Tone }] : []),
          ...(e.isCurrent ? [{ label: "Atual", tone: "accent" as Tone }] : []),
          ...translatedLangs(e.translations).map((l) => ({ label: l.toUpperCase(), tone: "blue" as Tone })),
        ],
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
        const uses = s._count.experiences + s._count.projects + s._count.certifications;
        return {
          id: s.id,
          title: s.name,
          subtitle: s.group ? `${s.group} · ${SKILL_CATEGORY_LABELS[s.category]}` : SKILL_CATEGORY_LABELS[s.category],
          badges: [
            {
              label: SKILL_STATUS_LABELS[s.status],
              tone: (s.status === "PROVEN" ? "success" : s.status === "PRACTICED" ? "blue" : "warning") as Tone,
            },
            ...(s.level ? [{ label: SKILL_LEVEL_LABELS[s.level], tone: "neutral" as Tone }] : []),
          ],
          meta: uses ? `${uses} ${uses === 1 ? "vínculo" : "vínculos"}` : undefined,
          body: s.evidence ?? undefined,
          values: { name: s.name, category: s.category, group: s.group, status: s.status, level: s.level, evidence: s.evidence },
        };
      });
    case "language":
      return p.languages.map((l) => ({
        id: l.id,
        title: languageName(l.language),
        subtitle: l.certificate ?? undefined,
        badges: [{ label: LANGUAGE_LEVEL_LABELS[l.level], tone: (l.level === "NATIVE" ? "accent" : "neutral") as Tone }],
        body: l.notes ?? undefined,
        values: { language: l.language, level: l.level, certificate: l.certificate, notes: l.notes },
      }));
    case "project":
      return p.projects.map((pr) => ({
        id: pr.id,
        title: pr.name,
        subtitle: [pr.role, pr.url ?? pr.repositoryUrl].filter(Boolean).join(" · ") || undefined,
        meta: formatPeriod(pr.startDate, pr.endDate, pr.isOngoing, L) || undefined,
        badges: [
          { label: PROJECT_KIND_LABELS[pr.kind], tone: "neutral" as Tone },
          ...(pr.isOngoing ? [{ label: "Em andamento", tone: "accent" as Tone }] : []),
          ...(pr.isLive ? [{ label: "Em produção", tone: "success" as Tone }] : []),
          ...translatedLangs(pr.translations).map((l) => ({ label: l.toUpperCase(), tone: "blue" as Tone })),
        ],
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
          subtitle: [c.issuer, c.workloadHours ? `${c.workloadHours} h` : null].filter(Boolean).join(" · "),
          meta: c.issueDate ? formatPeriod(c.issueDate, null, false, L) : undefined,
          badges: [
            { label: CERTIFICATION_KIND_LABELS[c.kind], tone: "neutral" as Tone },
            ...(expired ? [{ label: "Expirada", tone: "warning" as Tone }] : []),
            ...(c.credentialUrl ? [{ label: "Verificável", tone: "success" as Tone }] : []),
          ],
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
        title: countryName(n.countryCode),
        subtitle: n.recognizedAt ? `Reconhecida em ${formatDate(n.recognizedAt)}` : undefined,
        badges: [
          ...(n.isPrimary ? [{ label: "Principal", tone: "accent" as Tone }] : []),
          ...(n.hasPassport ? [{ label: "Passaporte", tone: "neutral" as Tone }] : []),
          ...(n.hasIdCard ? [{ label: "Identidade", tone: "neutral" as Tone }] : []),
        ],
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
        meta:
          w.validFrom || w.validUntil
            ? [w.validFrom ? formatDate(w.validFrom) : "…", w.validUntil ? formatDate(w.validUntil) : "sem prazo"].join(" – ")
            : undefined,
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
        badges: [
          { label: INSTRUCTION_SCOPE_LABELS[i.scope], tone: "neutral" as Tone },
          { label: i.isActive ? "Ativa" : "Inativa", tone: (i.isActive ? "success" : "neutral") as Tone },
        ],
        body: i.content,
        values: { title: i.title, scope: i.scope, content: i.content, isActive: i.isActive },
      }));
  }
}

export function skillOptions(p: ProfileAggregate) {
  return p.skills.map((s) => ({ id: s.id, name: s.name, status: s.status }));
}
