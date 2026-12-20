import { formatPeriod, parseMonthInput } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import {
  CERTIFICATION_KIND_LABELS,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_STATUS_LABELS,
  EXPERIENCE_TYPE_LABELS,
  LANGUAGE_LEVEL_LABELS,
  PROJECT_KIND_LABELS,
  SKILL_LEVEL_LABELS,
  SKILL_STATUS_LABELS,
  WORK_MODE_LABELS,
  educationTitle,
} from "@/modules/profiles/labels";
import type { ImportKind, ItemData } from "./items";

/** Um item da revisão resumido para o cartão (seguro para uso no cliente). */
export interface ItemSummary {
  /** Vazio quando o arquivo não dizia: a tela mostra o que falta. */
  title: string;
  subtitle: string;
  /** Período e detalhes curtos, já numa linha só. */
  facts: string;
  body: string;
  bullets: string[];
  chips: string[];
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const label = (labels: Record<string, string>, v: unknown) => labels[text(v)] ?? "";
const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");
const month = (v: unknown) => parseMonthInput(text(v));

export function describeItem(kind: ImportKind, d: ItemData): ItemSummary {
  const period = (open?: unknown) => formatPeriod(month(d.startDate), month(d.endDate), Boolean(open), "pt-BR");
  const base = { subtitle: "", facts: "", body: text(d.description), bullets: list(d.highlights), chips: list(d.technologies) };
  switch (kind) {
    case "experience":
      return {
        ...base,
        title: [text(d.title), text(d.projectName)].filter(Boolean).join(" — "),
        subtitle: join(text(d.organization), d.client ? `Cliente: ${text(d.client)}` : ""),
        facts: join(period(d.isCurrent), label(EXPERIENCE_TYPE_LABELS, d.type), label(WORK_MODE_LABELS, d.workMode), text(d.location)),
      };
    case "education":
      return {
        ...base,
        title: educationTitle({ course: text(d.course), degree: text(d.degree), level: label(EDUCATION_LEVEL_LABELS, d.level) }),
        subtitle: text(d.institution),
        facts: join(
          period(),
          text(d.course) ? label(EDUCATION_LEVEL_LABELS, d.level) : "",
          label(EDUCATION_STATUS_LABELS, d.status),
          text(d.currentPeriod),
          [text(d.city), text(d.state)].filter(Boolean).join("/"),
        ),
      };
    case "project":
      return { ...base, title: text(d.name), subtitle: text(d.role), facts: join(period(d.isOngoing), label(PROJECT_KIND_LABELS, d.kind)) };
    case "certification":
      return {
        ...base,
        title: text(d.name),
        subtitle: text(d.issuer),
        facts: join(formatPeriod(month(d.issueDate), null, false, "pt-BR"), label(CERTIFICATION_KIND_LABELS, d.kind), d.workloadHours ? `${String(d.workloadHours)} h` : ""),
      };
    case "skill":
      return { ...base, title: text(d.name), facts: join(label(SKILL_STATUS_LABELS, d.status), label(SKILL_LEVEL_LABELS, d.level)) };
    case "language":
      return { ...base, title: d.language ? languageName(text(d.language)) : "", subtitle: label(LANGUAGE_LEVEL_LABELS, d.level).replace(" — ", " · ") };
  }
}
