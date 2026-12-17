// Montagem do currículo: função pura (roda no servidor e no navegador para a pré-visualização).
// O conteúdo vem exclusivamente do perfil — nada é inventado. Traduções ausentes usam o texto
// original e geram avisos explícitos.
import { calculateAge, formatDate, formatMonthYear, formatPeriod } from "@/lib/dates";
import { countryName, EU_MEMBERS } from "@/lib/countries";
import { languageName, RESUME_LOCALE_VALUES, type ResumeLocale } from "@/lib/languages";
import { displayUrl } from "@/lib/utils";
import { normalizeResumeConfig, type ContactField, type ResumeConfig, type ResumeSection } from "./config";
import { dict } from "./i18n";

type Translations = unknown;

export interface ResumeSource {
  primaryLanguage: string;
  personal: {
    fullName: string;
    birthDate: Date | null;
    countryOfResidence: string | null;
    state: string | null;
    city: string | null;
    contactEmail: string | null;
    phone: string | null;
    linkedinUrl: string | null;
    githubUrl: string | null;
    portfolioUrl: string | null;
    websiteUrl: string | null;
    headline: string | null;
    summary: string | null;
    translations: Translations;
  } | null;
  nationalities: { countryCode: string; isPrimary: boolean }[];
  workAuthorizations: { countryCode: string; validUntil: Date | null }[];
  educations: {
    id: string;
    institution: string;
    level: string;
    course: string | null;
    status: string;
    currentPeriod: string | null;
    startDate: Date | null;
    endDate: Date | null;
    city: string | null;
    countryCode: string | null;
    description: string | null;
    highlights: string[];
    translations: Translations;
  }[];
  experiences: {
    id: string;
    type: string;
    title: string;
    organization: string;
    location: string | null;
    startDate: Date;
    endDate: Date | null;
    isCurrent: boolean;
    description: string | null;
    highlights: string[];
    translations: Translations;
  }[];
  skills: { id: string; name: string; category: string; status: string; level: string | null }[];
  languages: { id: string; language: string; level: string; certificate: string | null }[];
  projects: {
    id: string;
    name: string;
    role: string | null;
    url: string | null;
    repositoryUrl: string | null;
    startDate: Date | null;
    endDate: Date | null;
    isOngoing: boolean;
    description: string | null;
    highlights: string[];
    translations: Translations;
  }[];
  certifications: {
    id: string;
    kind: string;
    name: string;
    issuer: string;
    issueDate: Date | null;
    workloadHours: number | null;
    credentialUrl: string | null;
    description: string | null;
    translations: Translations;
  }[];
}

export interface ResumeEntry {
  id: string;
  title: string;
  org?: string;
  period?: string;
  location?: string;
  text?: string;
  bullets: string[];
  extra?: string;
}

export type ResumeBlock =
  | { key: "summary"; title: string; kind: "text"; text: string }
  | { key: Exclude<ResumeSection, "summary" | "skills" | "languages">; title: string; kind: "entries"; entries: ResumeEntry[] }
  | { key: "skills"; title: string; kind: "skills"; groups: { label: string | null; items: string[] }[] }
  | { key: "languages"; title: string; kind: "languages"; items: { id: string; name: string; level: string }[] };

export interface ResumeContact {
  field: ContactField;
  text: string;
  href?: string;
}

export interface ResumeModel {
  version: 1;
  language: ResumeLocale;
  name: string;
  headline: string | null;
  contacts: ResumeContact[];
  blocks: ResumeBlock[];
  warnings: string[];
}

export interface SectionItem {
  id: string;
  label: string;
}

const EU = new Set(EU_MEMBERS);

function asLocale(lang: string): ResumeLocale {
  return (RESUME_LOCALE_VALUES as string[]).includes(lang) ? (lang as ResumeLocale) : "pt-BR";
}

function nonEmpty(v: unknown): boolean {
  return Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim().length > 0 : v != null;
}

class Translator {
  readonly missing = new Set<string>();
  constructor(
    readonly lang: string,
    readonly same: boolean,
  ) {}
  pick<T extends string | string[] | null>(base: T, translations: Translations, field: string, label: string): T {
    if (this.same) return base;
    const t = (translations as Record<string, Record<string, unknown>> | null)?.[this.lang]?.[field];
    if (nonEmpty(t)) return t as T;
    if (nonEmpty(base)) this.missing.add(label);
    return base;
  }
}

function ordered<T extends { id: string }>(items: T[], order: string[] | undefined): T[] {
  if (!order?.length) return items;
  const idx = new Map(order.map((id, i) => [id, i]));
  return items
    .map((item, i) => ({ item, rank: idx.get(item.id) ?? 1_000_000 + i }))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.item);
}

const ENTRY_SECTIONS = {
  experience: (t: string) => !["VOLUNTEER", "EXTRACURRICULAR"].includes(t),
  volunteering: (t: string) => t === "VOLUNTEER",
  activities: (t: string) => t === "EXTRACURRICULAR",
} as const;

const CERT_SECTIONS = {
  certifications: (k: string) => k === "CERTIFICATION" || k === "COURSE",
  awards: (k: string) => k === "AWARD" || k === "COMPETITION",
} as const;

/** Itens disponíveis por seção (para o editor ocultar/reordenar). */
export function sectionItems(src: ResumeSource): Partial<Record<ResumeSection, SectionItem[]>> {
  return {
    experience: src.experiences.filter((e) => ENTRY_SECTIONS.experience(e.type)).map((e) => ({ id: e.id, label: `${e.title} · ${e.organization}` })),
    volunteering: src.experiences.filter((e) => ENTRY_SECTIONS.volunteering(e.type)).map((e) => ({ id: e.id, label: `${e.title} · ${e.organization}` })),
    activities: src.experiences.filter((e) => ENTRY_SECTIONS.activities(e.type)).map((e) => ({ id: e.id, label: `${e.title} · ${e.organization}` })),
    education: src.educations.map((e) => ({ id: e.id, label: `${e.course ?? e.level} · ${e.institution}` })),
    projects: src.projects.map((p) => ({ id: p.id, label: p.name })),
    certifications: src.certifications.filter((c) => CERT_SECTIONS.certifications(c.kind)).map((c) => ({ id: c.id, label: c.name })),
    awards: src.certifications.filter((c) => CERT_SECTIONS.awards(c.kind)).map((c) => ({ id: c.id, label: c.name })),
    skills: src.skills.map((s) => ({ id: s.id, label: s.status === "LEARNING" ? `${s.name} (em desenvolvimento)` : s.name })),
    languages: src.languages.map((l) => ({ id: l.id, label: languageName(l.language) })),
  };
}

export function buildResumeModel(src: ResumeSource, rawConfig: unknown, language: string, today?: Date): ResumeModel {
  const config: ResumeConfig = normalizeResumeConfig(rawConfig);
  const locale = asLocale(language);
  const d = dict(locale);
  const tr = new Translator(locale, locale === src.primaryLanguage);
  const hidden = new Set(config.hiddenItems);
  const p = src.personal;
  const warnings: string[] = [];

  // ── Cabeçalho ──
  const name = p?.fullName ?? "";
  const headline = config.headline ?? (p ? tr.pick(p.headline, p.translations, "headline", "Título profissional") : null);

  const contacts: ResumeContact[] = [];
  const c = config.contact;
  if (p) {
    if (c.location) {
      const loc = [p.city, p.state, p.countryOfResidence ? countryName(p.countryOfResidence, locale) : null].filter(Boolean).join(", ");
      if (loc) contacts.push({ field: "location", text: loc });
    }
    if (c.email && p.contactEmail) contacts.push({ field: "email", text: p.contactEmail, href: `mailto:${p.contactEmail}` });
    if (c.phone && p.phone) contacts.push({ field: "phone", text: p.phone, href: `tel:${p.phone.replace(/[^\d+]/g, "")}` });
    const links: [ContactField, string | null][] = [
      ["linkedin", p.linkedinUrl],
      ["github", p.githubUrl],
      ["portfolio", p.portfolioUrl],
      ["website", p.websiteUrl],
    ];
    for (const [field, url] of links) if (c[field] && url) contacts.push({ field, text: displayUrl(url), href: url });
    if (c.age && p.birthDate) {
      const age = today ? calculateAge(p.birthDate, { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1, day: today.getUTCDate() }) : calculateAge(p.birthDate);
      contacts.push({ field: "age", text: d.years(age) });
    }
    if (c.birthDate && p.birthDate) contacts.push({ field: "birthDate", text: `${d.bornOn}: ${formatDate(p.birthDate, locale)}` });
  }
  if (c.nationality && src.nationalities.length) {
    const sorted = [...src.nationalities].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    contacts.push({ field: "nationality", text: `${d.citizenship}: ${sorted.map((n) => countryName(n.countryCode, locale)).join(", ")}` });
  }
  if (c.workAuthorization) {
    const eu = src.nationalities.find((n) => EU.has(n.countryCode));
    const now = today ?? new Date();
    const declared = src.workAuthorizations.filter((w) => !w.validUntil || w.validUntil >= now).map((w) => countryName(w.countryCode, locale));
    if (eu) contacts.push({ field: "workAuthorization", text: d.euWork(countryName(eu.countryCode, locale)) });
    else if (declared.length) contacts.push({ field: "workAuthorization", text: `${d.workAuth}: ${declared.join(", ")}` });
  }

  // ── Seções ──
  const blocks: ResumeBlock[] = [];
  for (const { key, visible } of config.sections) {
    if (!visible) continue;
    const title = d.sections[key];
    const order = config.itemOrder[key];

    if (key === "summary") {
      const text = config.summary ?? (p ? tr.pick(p.summary, p.translations, "summary", "Resumo profissional") : null);
      if (text) blocks.push({ key, title, kind: "text", text });
      continue;
    }

    if (key === "experience" || key === "volunteering" || key === "activities") {
      const items = ordered(src.experiences.filter((e) => ENTRY_SECTIONS[key](e.type) && !hidden.has(e.id)), order);
      const entries = items.map((e) => {
        const label = `Experiência “${e.title}”`;
        return {
          id: e.id,
          title: tr.pick(e.title, e.translations, "title", label),
          org: e.organization,
          location: e.location ?? undefined,
          period: formatPeriod(e.startDate, e.endDate, e.isCurrent, locale),
          text: tr.pick(e.description, e.translations, "description", label) ?? undefined,
          bullets: tr.pick(e.highlights, e.translations, "highlights", label),
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "education") {
      const items = ordered(src.educations.filter((e) => !hidden.has(e.id)), order);
      const entries = items.map((e) => {
        const label = `Formação “${e.course ?? e.institution}”`;
        const course = tr.pick(e.course, e.translations, "course", label);
        const start = e.startDate ? formatMonthYear(e.startDate, locale) : null;
        const end = e.endDate ? formatMonthYear(e.endDate, locale) : null;
        let period: string | undefined;
        if (e.status === "IN_PROGRESS") period = [start, end ? `${end} (${d.expected})` : d.inProgress].filter(Boolean).join(" – ");
        else period = [start, end].filter(Boolean).join(" – ") || undefined;
        const loc = [e.city, e.countryCode ? countryName(e.countryCode, locale) : null].filter(Boolean).join(", ");
        return {
          id: e.id,
          title: course ? `${course}` : (d.education[e.level] ?? d.education.OUTRO!),
          org: e.institution,
          location: loc || undefined,
          period,
          text: tr.pick(e.description, e.translations, "description", label) ?? undefined,
          bullets: tr.pick(e.highlights, e.translations, "highlights", label),
          extra: e.status === "IN_PROGRESS" && e.currentPeriod && tr.same ? `${d.currentPeriod}: ${e.currentPeriod}` : undefined,
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "projects") {
      const items = ordered(src.projects.filter((x) => !hidden.has(x.id)), order);
      const entries = items.map((x) => {
        const label = `Projeto “${x.name}”`;
        const links = [x.url, x.repositoryUrl].filter((u): u is string => Boolean(u)).map(displayUrl);
        return {
          id: x.id,
          title: x.name,
          org: tr.pick(x.role, x.translations, "role", label) ?? undefined,
          period: formatPeriod(x.startDate, x.endDate, x.isOngoing, locale) || undefined,
          text: tr.pick(x.description, x.translations, "description", label) ?? undefined,
          bullets: tr.pick(x.highlights, x.translations, "highlights", label),
          extra: links.length ? links.join(" · ") : undefined,
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "certifications" || key === "awards") {
      const items = ordered(src.certifications.filter((x) => CERT_SECTIONS[key](x.kind) && !hidden.has(x.id)), order);
      const entries = items.map((x) => {
        const label = `Certificação “${x.name}”`;
        const extra = [x.workloadHours ? `${x.workloadHours} ${d.hours}` : null, x.credentialUrl ? displayUrl(x.credentialUrl) : null]
          .filter(Boolean)
          .join(" · ");
        return {
          id: x.id,
          title: tr.pick(x.name, x.translations, "name", label),
          org: x.issuer,
          period: x.issueDate ? formatMonthYear(x.issueDate, locale) : undefined,
          text: tr.pick(x.description, x.translations, "description", label) ?? undefined,
          bullets: [],
          extra: extra || undefined,
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "skills") {
      const visibleSkills = ordered(
        src.skills.filter((s) => !hidden.has(s.id) && (config.skills.includeLearning || s.status !== "LEARNING")),
        order,
      );
      const fmt = (s: (typeof visibleSkills)[number]) =>
        config.skills.showLevels && s.level && s.status !== "LEARNING" ? `${s.name} (${d.levels[s.level as keyof typeof d.levels] ?? s.level})` : s.name;
      const established = visibleSkills.filter((s) => s.status !== "LEARNING");
      const learning = visibleSkills.filter((s) => s.status === "LEARNING");
      const groups: { label: string | null; items: string[] }[] = [];
      if (config.skills.groupBy === "category") {
        for (const cat of Object.keys(d.categories) as (keyof typeof d.categories)[]) {
          const items = established.filter((s) => s.category === cat).map(fmt);
          if (items.length) groups.push({ label: d.categories[cat], items });
        }
      } else if (config.skills.groupBy === "status") {
        for (const st of ["PROVEN", "PRACTICED"] as const) {
          const items = established.filter((s) => s.status === st).map(fmt);
          if (items.length) groups.push({ label: d.statuses[st], items });
        }
      } else if (established.length) {
        groups.push({ label: null, items: established.map(fmt) });
      }
      // Competências em desenvolvimento ficam sempre separadas — nunca são apresentadas como domínio.
      if (learning.length) groups.push({ label: d.learning, items: learning.map((s) => s.name) });
      if (groups.length) blocks.push({ key, title, kind: "skills", groups });
      continue;
    }

    if (key === "languages") {
      const items = ordered(src.languages.filter((l) => !hidden.has(l.id)), order).map((l) => ({
        id: l.id,
        name: languageName(l.language, locale),
        level: [l.level === "NATIVE" ? d.native : l.level, l.certificate].filter(Boolean).join(" · "),
      }));
      if (items.length) blocks.push({ key, title, kind: "languages", items });
    }
  }

  if (tr.missing.size) {
    const list = [...tr.missing];
    warnings.push(
      `${list.length} ${list.length === 1 ? "texto sem tradução" : "textos sem tradução"} para ${languageName(locale)} — o original foi usado: ${list
        .slice(0, 6)
        .join(", ")}${list.length > 6 ? "…" : ""}.`,
    );
  }
  if (!p?.contactEmail && !p?.phone) warnings.push("Nenhum contato (e-mail ou telefone) cadastrado no perfil.");

  return { version: 1, language: locale, name, headline, contacts, blocks, warnings };
}

/** Texto corrido do currículo (para busca, comparação de versões e testes de ATS). */
export function resumeToPlainText(m: ResumeModel): string {
  const out: string[] = [m.name];
  if (m.headline) out.push(m.headline);
  if (m.contacts.length) out.push(m.contacts.map((c) => c.text).join(" | "));
  for (const b of m.blocks) {
    out.push("", b.title.toUpperCase());
    if (b.kind === "text") out.push(b.text);
    if (b.kind === "entries")
      for (const e of b.entries) {
        out.push([e.title, e.org, e.location, e.period].filter(Boolean).join(" — "));
        if (e.text) out.push(e.text);
        for (const bl of e.bullets) out.push(`• ${bl}`);
        if (e.extra) out.push(e.extra);
      }
    if (b.kind === "skills") for (const g of b.groups) out.push(`${g.label ? `${g.label}: ` : ""}${g.items.join(", ")}`);
    if (b.kind === "languages") out.push(b.items.map((i) => `${i.name} (${i.level})`).join(", "));
  }
  return out.join("\n");
}
