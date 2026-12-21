// Montagem do currículo: função pura (roda no servidor e no navegador para a pré-visualização).
// O conteúdo vem exclusivamente do perfil — nada é inventado. Sem tradução, sai o texto original, e o
// modelo diz quais foram para o editor poder avisar.
import { calculateAge, formatDate, formatMonthYear, formatPeriod } from "@/lib/dates";
import { countryName, EU_MEMBERS } from "@/lib/countries";
import { languageName, RESUME_LOCALE_VALUES, type ResumeLocale } from "@/lib/languages";
import { displayUrl } from "@/lib/utils";
import { RESUME_SECTIONS, normalizeResumeConfig, type ContactField, type ResumeConfig, type ResumeSection } from "./config";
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
    degree: string | null;
    course: string | null;
    status: string;
    currentPeriod: string | null;
    startDate: Date | null;
    endDate: Date | null;
    city: string | null;
    state: string | null;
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
    projectName: string | null;
    client: string | null;
    location: string | null;
    startDate: Date;
    endDate: Date | null;
    isCurrent: boolean;
    description: string | null;
    highlights: string[];
    technologies: string[];
    url: string | null;
    repositoryUrl: string | null;
    translations: Translations;
  }[];
  skills: { id: string; name: string; category: string; group: string | null; status: string; level: string | null }[];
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
    isLive: boolean;
    description: string | null;
    highlights: string[];
    technologies: string[];
    translations: Translations;
  }[];
  certifications: {
    id: string;
    kind: string;
    name: string;
    issuer: string | null;
    issueDate: Date | null;
    workloadHours: number | null;
    credentialUrl: string | null;
    description: string | null;
    translations: Translations;
  }[];
}

export interface ResumeLink {
  label: string;
  href: string;
}

export interface ResumeEntry {
  id: string;
  title: string;
  /** Projeto/produto (experiências) — exibido como "título — projeto". */
  subtitle?: string;
  /** Observação curta após o título, ex.: "em produção". */
  note?: string;
  /** Complemento do título no modelo Profissional, ex.: "em curso". */
  titleSuffix?: string;
  org?: string;
  /** Já rotulado: "Cliente: …". */
  client?: string;
  period?: string;
  location?: string;
  /** Situação da formação ("Cursando atualmente") e datas por extenso. */
  status?: string;
  statusDates?: string;
  tech?: string[];
  text?: string;
  bullets: string[];
  /** Linha complementar dos modelos Clássico/Moderno (URLs por extenso, carga horária). */
  extra?: string;
  /** Links com rótulo curto (Site, Repositório, Ver credencial) — modelo Profissional. */
  links?: ResumeLink[];
}

export interface ResumeLanguageItem {
  id: string;
  name: string;
  /** "Nativo · TOEFL 100" ou "C2". */
  level: string;
  /** Versão curta para uso na mesma linha: "nativo", "C2". */
  inline: string;
}

export type ResumeBlock =
  | { key: "summary"; title: string; kind: "text"; text: string }
  | {
      key: Exclude<ResumeSection, "summary" | "skills" | "languages">;
      title: string;
      kind: "entries";
      entries: ResumeEntry[];
      /** Idiomas incorporados a esta seção (opção "Certificações & idiomas"). */
      languages?: { label: string; items: ResumeLanguageItem[] };
    }
  | { key: "skills"; title: string; kind: "skills"; groups: { label: string | null; items: string[] }[] }
  | { key: "languages"; title: string; kind: "languages"; items: ResumeLanguageItem[] };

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
  /** O que saiu no idioma original por falta de tradução no perfil. */
  untranslated: string[];
}

export interface SectionItem {
  id: string;
  label: string;
  /** Segunda linha: onde foi, ou a situação. */
  detail?: string;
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

/** Itens do perfil em cada seção, na ordem escolhida para este currículo (para o editor esconder e reordenar). */
export function sectionItems(src: ResumeSource, config: ResumeConfig): Record<ResumeSection, SectionItem[]> {
  const pt = dict("pt-BR");
  const jobs = (key: keyof typeof ENTRY_SECTIONS) =>
    src.experiences.filter((e) => ENTRY_SECTIONS[key](e.type)).map((e) => ({ id: e.id, label: e.title, detail: e.organization }));
  const certificates = (key: keyof typeof CERT_SECTIONS) =>
    src.certifications.filter((c) => CERT_SECTIONS[key](c.kind)).map((c) => ({ id: c.id, label: c.name, detail: c.issuer ?? undefined }));
  const items: Record<ResumeSection, SectionItem[]> = {
    summary: [],
    experience: jobs("experience"),
    volunteering: jobs("volunteering"),
    activities: jobs("activities"),
    education: src.educations.map((e) => ({ id: e.id, label: e.course ?? e.degree ?? pt.education[e.level] ?? pt.education.OUTRO!, detail: e.institution })),
    projects: src.projects.map((p) => ({ id: p.id, label: p.name, detail: p.role ?? undefined })),
    certifications: certificates("certifications"),
    awards: certificates("awards"),
    skills: src.skills.map((s) => ({ id: s.id, label: s.name, detail: s.status === "LEARNING" ? pt.learning : undefined })),
    languages: src.languages.map((l) => ({ id: l.id, label: languageName(l.language) })),
  };
  for (const key of RESUME_SECTIONS) items[key] = ordered(items[key], config.itemOrder[key]);
  return items;
}

/** Título e resumo que vêm do perfil, no idioma do currículo (ou no original, sem tradução). */
export function profileTexts(src: ResumeSource, language: string): { headline: string | null; summary: string | null } {
  const locale = asLocale(language);
  const tr = new Translator(locale, locale === src.primaryLanguage);
  const p = src.personal;
  return { headline: p && tr.pick(p.headline, p.translations, "headline", ""), summary: p && tr.pick(p.summary, p.translations, "summary", "") };
}

export function buildResumeModel(src: ResumeSource, rawConfig: unknown, language: string, today?: Date): ResumeModel {
  const config: ResumeConfig = normalizeResumeConfig(rawConfig);
  const locale = asLocale(language);
  const d = dict(locale);
  const tr = new Translator(locale, locale === src.primaryLanguage);
  const hidden = new Set(config.hiddenItems);
  const p = src.personal;
  // Textos próprios deste currículo (personalização conferida): substituem os do perfil.
  const own = (id: string) => config.itemTexts[id];

  // ── Cabeçalho ──
  const name = p?.fullName ?? "";
  const headline = config.headline ?? (p ? tr.pick(p.headline, p.translations, "headline", "Título profissional") : null);

  const contacts: ResumeContact[] = [];
  const c = config.contact;
  if (p) {
    if (c.location) {
      // Em currículos em português para quem mora no Brasil, o país é redundante ("Belo Horizonte, MG").
      const showCountry = p.countryOfResidence && !(locale === "pt-BR" && p.countryOfResidence === "BR");
      const loc = [p.city, p.state, showCountry ? countryName(p.countryOfResidence!, locale) : null].filter(Boolean).join(", ");
      if (loc) contacts.push({ field: "location", text: loc });
    }
    // Ordem usual em currículos brasileiros: cidade · telefone · e-mail.
    if (c.phone && p.phone) contacts.push({ field: "phone", text: p.phone, href: `tel:${p.phone.replace(/[^\d+]/g, "")}` });
    if (c.email && p.contactEmail) contacts.push({ field: "email", text: p.contactEmail, href: `mailto:${p.contactEmail}` });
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
  const dateStyle = config.layout.dateStyle;
  const period = (a: Date | null, b: Date | null, current: boolean) => formatPeriod(a, b, current, locale, dateStyle) || undefined;
  const year = (x: Date) => (dateStyle === "year" ? String(x.getUTCFullYear()) : formatMonthYear(x, locale));
  const titleOf = (key: ResumeSection) => config.titles[key] ?? d.sections[key];
  const links = (pairs: [string, string | null | undefined][]): ResumeLink[] =>
    pairs.filter((x): x is [string, string] => Boolean(x[1])).map(([label, href]) => ({ label, href }));

  const languageItems: ResumeLanguageItem[] = ordered(src.languages.filter((l) => !hidden.has(l.id)), config.itemOrder.languages).map((l) => ({
    id: l.id,
    name: languageName(l.language, locale),
    level: [l.level === "NATIVE" ? d.native : l.level, l.certificate].filter(Boolean).join(" · "),
    inline: l.level === "NATIVE" ? d.nativeInline : l.level,
  }));
  const languagesVisible = config.sections.some((x) => x.key === "languages" && x.visible) && languageItems.length > 0;
  const certsVisible =
    config.sections.some((x) => x.key === "certifications" && x.visible) &&
    src.certifications.some((x) => CERT_SECTIONS.certifications(x.kind) && !hidden.has(x.id));
  const mergeLanguages = config.layout.mergeLanguages && languagesVisible && certsVisible;

  const blocks: ResumeBlock[] = [];
  for (const { key, visible } of config.sections) {
    if (!visible) continue;
    const title = titleOf(key);
    const order = config.itemOrder[key];

    if (key === "summary") {
      const text = config.summary ?? (p ? tr.pick(p.summary, p.translations, "summary", "Resumo profissional") : null);
      if (text) blocks.push({ key, title, kind: "text", text });
      continue;
    }

    if (key === "experience" || key === "volunteering" || key === "activities") {
      const items = ordered(src.experiences.filter((e) => ENTRY_SECTIONS[key](e.type) && !hidden.has(e.id)), order);
      const entries = items.map((e): ResumeEntry => {
        const label = `Experiência “${e.title}”`;
        const urls = [e.url, e.repositoryUrl].filter((u): u is string => Boolean(u)).map(displayUrl);
        return {
          id: e.id,
          title: own(e.id)?.title ?? tr.pick(e.title, e.translations, "title", label),
          subtitle: e.projectName ?? undefined,
          org: e.organization,
          client: e.client ? `${d.client}: ${e.client}` : undefined,
          location: e.location ?? undefined,
          period: period(e.startDate, e.endDate, e.isCurrent),
          tech: e.technologies.length ? e.technologies : undefined,
          text: own(e.id)?.description ?? tr.pick(e.description, e.translations, "description", label) ?? undefined,
          bullets: own(e.id)?.highlights ?? tr.pick(e.highlights, e.translations, "highlights", label),
          extra: urls.length ? urls.join(" · ") : undefined,
          links: links([
            [d.site, e.url],
            [d.repository, e.repositoryUrl],
          ]),
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "education") {
      const items = ordered(src.educations.filter((e) => !hidden.has(e.id)), order);
      const entries = items.map((e): ResumeEntry => {
        const label = `Formação “${e.course ?? e.institution}”`;
        const ownTitle = own(e.id)?.title;
        const course = ownTitle ? null : tr.pick(e.course, e.translations, "course", label);
        const degree = ownTitle ? null : tr.pick(e.degree, e.translations, "degree", label);
        const title = ownTitle ?? (course ? (degree ? `${degree} ${d.degreeIn} ${course}` : course) : (degree ?? d.education[e.level] ?? d.education.OUTRO!));
        const start = e.startDate ? formatMonthYear(e.startDate, locale) : null;
        const end = e.endDate ? formatMonthYear(e.endDate, locale) : null;
        const inProgress = e.status === "IN_PROGRESS";
        let periodText: string | undefined;
        if (inProgress) periodText = [start, end ? `${end} (${d.expected})` : d.inProgress].filter(Boolean).join(" – ");
        else periodText = [start, end].filter(Boolean).join(" – ") || undefined;
        if (dateStyle === "year") {
          const sy = e.startDate ? year(e.startDate) : null;
          const ey = e.endDate ? year(e.endDate) : null;
          periodText = inProgress ? [sy, ey ? `${ey} (${d.expected})` : d.inProgress].filter(Boolean).join(" – ") : [sy, ey].filter(Boolean).join(" – ") || undefined;
        }
        const statusDates = inProgress
          ? [e.startDate ? d.startedIn(year(e.startDate)) : null, e.endDate ? d.expectedEnd(year(e.endDate)) : null].filter(Boolean).join(", ")
          : e.status === "COMPLETED" && e.endDate
            ? d.completedIn(year(e.endDate))
            : periodText;
        const place = locale === "pt-BR" ? [e.city, e.state].filter(Boolean).join("/") : [e.city, e.state].filter(Boolean).join(", ");
        const loc = [place || null, e.countryCode && !(locale === "pt-BR" && e.countryCode === "BR") ? countryName(e.countryCode, locale) : null]
          .filter(Boolean)
          .join(", ");
        return {
          id: e.id,
          title,
          titleSuffix: inProgress ? d.enrolledShort : undefined,
          org: e.institution,
          location: loc || undefined,
          period: periodText,
          status: inProgress ? (e.currentPeriod && tr.same ? `${d.enrolled} (${e.currentPeriod})` : d.enrolled) : undefined,
          statusDates: statusDates || undefined,
          text: own(e.id)?.description ?? tr.pick(e.description, e.translations, "description", label) ?? undefined,
          bullets: own(e.id)?.highlights ?? tr.pick(e.highlights, e.translations, "highlights", label),
          extra: inProgress && e.currentPeriod && tr.same ? `${d.currentPeriod}: ${e.currentPeriod}` : undefined,
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "projects") {
      const items = ordered(src.projects.filter((x) => !hidden.has(x.id)), order);
      const entries = items.map((x): ResumeEntry => {
        const label = `Projeto “${x.name}”`;
        const urls = [x.url, x.repositoryUrl].filter((u): u is string => Boolean(u)).map(displayUrl);
        return {
          id: x.id,
          title: x.name,
          note: x.isLive ? d.live : undefined,
          org: tr.pick(x.role, x.translations, "role", label) ?? undefined,
          period: period(x.startDate, x.endDate, x.isOngoing),
          tech: x.technologies.length ? x.technologies : undefined,
          text: own(x.id)?.description ?? tr.pick(x.description, x.translations, "description", label) ?? undefined,
          bullets: own(x.id)?.highlights ?? tr.pick(x.highlights, x.translations, "highlights", label),
          extra: urls.length ? urls.join(" · ") : undefined,
          links: links([
            [d.site, x.url],
            [d.repository, x.repositoryUrl],
          ]),
        };
      });
      if (entries.length) blocks.push({ key, title, kind: "entries", entries });
      continue;
    }

    if (key === "certifications" || key === "awards") {
      const items = ordered(src.certifications.filter((x) => CERT_SECTIONS[key](x.kind) && !hidden.has(x.id)), order);
      const entries = items.map((x): ResumeEntry => {
        const label = `Certificação “${x.name}”`;
        const extra = [x.workloadHours ? `${x.workloadHours} ${d.hours}` : null, x.credentialUrl ? displayUrl(x.credentialUrl) : null]
          .filter(Boolean)
          .join(" · ");
        return {
          id: x.id,
          title: own(x.id)?.title ?? tr.pick(x.name, x.translations, "name", label),
          org: x.issuer ?? undefined,
          period: x.issueDate ? year(x.issueDate) : undefined,
          text: own(x.id)?.description ?? tr.pick(x.description, x.translations, "description", label) ?? undefined,
          bullets: [],
          extra: extra || undefined,
          links: links([[d.viewCredential, x.credentialUrl]]),
        };
      });
      if (key === "certifications" && mergeLanguages && entries.length) {
        blocks.push({
          key,
          title: config.titles.certifications ?? d.certsAndLanguages,
          kind: "entries",
          entries,
          languages: { label: titleOf("languages"), items: languageItems },
        });
        continue;
      }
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
      const categoryLabel = (c: string) => d.categories[c as keyof typeof d.categories] ?? d.categories.OTHER;
      if (config.skills.groupBy === "group") {
        // Grupos definidos no perfil ("Linguagens", "Front-end"…), na ordem em que aparecem.
        const byLabel = new Map<string, string[]>();
        for (const s of established) {
          const group = s.group?.trim();
          const lbl = (group && config.groupLabels[group]) || group || categoryLabel(s.category);
          if (!byLabel.has(lbl)) byLabel.set(lbl, []);
          byLabel.get(lbl)!.push(fmt(s));
        }
        for (const [label, items] of byLabel) groups.push({ label, items });
      } else if (config.skills.groupBy === "category") {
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
      if (mergeLanguages) continue; // já incluídos em "Certificações & idiomas"
      if (languageItems.length) blocks.push({ key, title, kind: "languages", items: languageItems });
    }
  }

  return { version: 1, language: locale, name, headline, contacts, blocks, untranslated: [...tr.missing] };
}

/** Texto corrido do currículo (para busca, comparação de versões e testes de ATS). */
export function resumeToPlainText(m: ResumeModel): string {
  const out: string[] = [m.name];
  if (m.headline) out.push(m.headline);
  if (m.contacts.length) out.push(m.contacts.map((c) => c.text).join(" | "));
  for (const b of m.blocks) {
    out.push("", b.title.toUpperCase());
    if (b.kind === "text") out.push(b.text);
    if (b.kind === "entries") {
      for (const e of b.entries) {
        out.push([e.subtitle ? `${e.title} — ${e.subtitle}` : e.title, e.org, e.client, e.location, e.period].filter(Boolean).join(" — "));
        if (e.tech?.length) out.push(e.tech.join(", "));
        if (e.text) out.push(e.text);
        for (const bl of e.bullets) out.push(`• ${bl}`);
        if (e.extra) out.push(e.extra);
      }
      if (b.languages) out.push(`${b.languages.label}: ${b.languages.items.map((i) => `${i.name} (${i.inline})`).join(", ")}`);
    }
    if (b.kind === "skills") for (const g of b.groups) out.push(`${g.label ? `${g.label}: ` : ""}${g.items.join(", ")}`);
    if (b.kind === "languages") out.push(b.items.map((i) => `${i.name} (${i.level})`).join(", "));
  }
  return out.join("\n");
}
