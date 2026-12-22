import "server-only";
import { htmlToText, oneLine } from "@/modules/sources/text";
import { fetchJson } from "@/modules/sources/http";
import type { GreenhouseJobRef } from "../channel";
import { isYesNo } from "./options";
import type { FieldType, FormField } from "./types";

/**
 * Perguntas do formulário de uma vaga no Greenhouse, pela API pública de quadros de vagas
 * (`?questions=true`). Permite preparar e revisar as respostas antes de abrir o formulário. O envio não
 * passa por essa API: ela exige a chave da empresa (https://developers.greenhouse.io/job-board.html).
 */

interface GreenhouseField {
  name?: string;
  type?: string;
  values?: { label?: string; value?: unknown }[];
}
interface GreenhouseQuestion {
  label?: string;
  required?: boolean | null;
  description?: string | null;
  fields?: GreenhouseField[];
}
interface DemographicQuestion {
  id?: number;
  label?: string;
  required?: boolean;
  type?: string;
  answer_options?: { label?: string }[];
}
interface GreenhouseForm {
  questions?: GreenhouseQuestion[];
  location_questions?: GreenhouseQuestion[];
  compliance?: { type?: string; questions?: GreenhouseQuestion[] }[] | null;
  demographic_questions?: { header?: string | null; questions?: DemographicQuestion[] } | null;
}

const MAX_FIELDS = 120;

function fieldType(type: string | undefined, options: string[]): FieldType | null {
  switch (type) {
    case "input_text":
      return "TEXT";
    case "textarea":
      return "LONG_TEXT";
    case "input_file":
      return "FILE";
    case "multi_value_single_select":
      return isYesNo(options) ? "YES_NO" : "SELECT";
    case "multi_value_multi_select":
      return "MULTI_SELECT";
    default:
      // input_hidden (latitude, longitude...): o próprio formulário cuida.
      return null;
  }
}

function fromQuestion(q: GreenhouseQuestion, section: string | null): FormField[] {
  const label = oneLine(htmlToText(q.label), 600);
  if (!label) return [];
  const out: FormField[] = [];
  for (const f of q.fields ?? []) {
    const options = (f.values ?? []).map((v) => oneLine(v.label, 300)).filter((v): v is string => Boolean(v));
    const type = fieldType(f.type, options);
    if (!type || !f.name) continue;
    // "Resume/CV" aceita arquivo ou texto colado: o arquivo basta.
    if (type === "LONG_TEXT" && (q.fields ?? []).some((x) => x.type === "input_file")) continue;
    out.push({ id: f.name, name: f.name, label, type, options, required: q.required === true, section });
  }
  return out;
}

export function parseGreenhouseForm(json: unknown): FormField[] {
  const form = (json ?? {}) as GreenhouseForm;
  const fields = [
    ...(form.questions ?? []).flatMap((q) => fromQuestion(q, null)),
    ...(form.location_questions ?? []).flatMap((q) => fromQuestion(q, null)),
    ...(form.compliance ?? []).flatMap((block) => (block.questions ?? []).flatMap((q) => fromQuestion(q, "Voluntary self-identification"))),
  ];
  const demographic = form.demographic_questions;
  for (const q of demographic?.questions ?? []) {
    const label = oneLine(htmlToText(q.label), 600);
    if (!label || !q.id) continue;
    const options = (q.answer_options ?? []).map((o) => oneLine(o.label, 300)).filter((v): v is string => Boolean(v));
    fields.push({ id: `demographic_${q.id}`, name: null, label, type: q.type === "multi_value_multi_select" ? "MULTI_SELECT" : "SELECT", options, required: q.required === true, section: "Demographic survey" });
  }
  return fields.slice(0, MAX_FIELDS);
}

/** Lê as perguntas do formulário. Uma consulta à API pública, sem dados da pessoa. */
export async function fetchGreenhouseForm(ref: GreenhouseJobRef): Promise<FormField[]> {
  return parseGreenhouseForm(await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.board)}/jobs/${ref.jobId}?questions=true`, "Greenhouse", { timeoutMs: 15_000 }));
}
