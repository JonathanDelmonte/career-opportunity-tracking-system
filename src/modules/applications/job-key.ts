import { matchJobUrl } from "@/modules/alerts/parse";
import { stripTracking } from "@/modules/sources/text";
import { greenhouseJob } from "./channel";

/**
 * Reconhece a mesma vaga em endereços diferentes: a página do anúncio, a do formulário ("/apply",
 * "/application") e a de confirmação. É assim que a extensão sabe a que candidatura a página pertence.
 */

export interface JobKey {
  key: string;
  /** Trecho que aparece em todos os endereços da vaga, para a busca no banco. */
  needle: string;
}

/** Fim do endereço que muda entre o anúncio, o formulário e a confirmação. */
const STEP = /\/(apply|application|applications|form|c\/new|new|confirmation|thanks|thank-you|thank_you|success|candidatar|candidatura|inscricao|bewerben|postuler)$/i;
/** Parâmetros que dizem qual é a vaga em sites de carreira feitos sob medida. */
const JOB_PARAM = /^(gh_jid|jobid|job_id|job|jid|id|vaga|vaga_id|vagaid|positionid|position|opening|req|reqid|requisitionid|jobreq)$/i;

export function jobKey(raw: string): JobKey | null {
  let url: URL;
  try {
    url = new URL(stripTracking(raw));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");

  // O número da vaga do Greenhouse vale em qualquer endereço, inclusive no formulário dentro do site da empresa.
  const greenhouse = greenhouseJob(raw)?.jobId ?? url.searchParams.get("gh_jid");
  if (greenhouse && /^\d+$/.test(greenhouse)) return { key: `greenhouse:${greenhouse}`, needle: greenhouse };

  if (host.endsWith(".gupy.io")) {
    // Anúncio: /jobs/123. Candidatura: /candidates/jobs/123/apply e variações.
    const id = matchJobUrl(raw)?.id ?? /\/jobs?\/(\d{4,})(?:\/|$)/.exec(url.pathname)?.[1] ?? url.searchParams.get("jobId");
    if (id && /^\d{4,}$/.test(id)) return { key: `gupy:${id}`, needle: id };
  }
  // No Workday, o formulário tem várias etapas depois de "/apply".
  const known = matchJobUrl(host.endsWith(".myworkdayjobs.com") ? raw.replace(/\/apply(?:[/?#].*)?$/i, "") : raw);
  if (known) return { key: `${known.site}:${known.id}`, needle: known.id.split(":").pop()! };

  let path = url.pathname.replace(/\/+$/, "");
  while (STEP.test(path)) path = path.replace(STEP, "");
  const params = [...url.searchParams].filter(([k, v]) => JOB_PARAM.test(k) && v).sort(([a], [b]) => a.localeCompare(b));
  // A página inicial do site não identifica vaga nenhuma.
  if (path.length < 2 && !params.length) return null;
  const query = params.length ? `?${params.map(([k, v]) => `${k.toLowerCase()}=${v}`).join("&")}` : "";
  const needle = path.length >= 2 ? `${host}${path}` : host;
  return { key: `${host}${path.toLowerCase()}${query}`, needle };
}

/** Os dois endereços são da mesma vaga? */
export function sameJob(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const [ka, kb] = [jobKey(a), jobKey(b)];
  return Boolean(ka && kb && ka.key === kb.key);
}

/** Parâmetros com cara de sessão ou senha não são guardados. Número puro costuma ser o código da vaga. */
const SECRET_PARAM = /(token|session|sid|auth|jwt|secret|ticket|signature|password|senha|apikey|api_key|access|email|phone|cpf)/i;

/** Valor longo demais para ser o código de uma vaga: costuma ser estado da sessão. */
const PARAM_MAX = 100;

function clean(raw: string, keep: (name: string, value: string) => boolean): string {
  try {
    const url = new URL(stripTracking(raw));
    url.hash = "";
    url.username = "";
    url.password = "";
    for (const [k, v] of [...url.searchParams]) if (!keep(k, v)) url.searchParams.delete(k);
    return url.toString().slice(0, 2_000);
  } catch {
    return "";
  }
}

/** Endereço do formulário, para abrir de novo: sem rastreamento, sem âncora e sem dados de sessão. */
export const pageAddress = (raw: string): string => clean(raw, (k, v) => v.length <= PARAM_MAX && (!SECRET_PARAM.test(k) || /^\d{1,15}$/.test(v)));

/** Endereço da página de confirmação, só para o registro: fica o que diz qual é a vaga e nada mais. */
export const recordAddress = (raw: string): string => clean(raw, (k, v) => v.length <= PARAM_MAX && JOB_PARAM.test(k));
