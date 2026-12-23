import { decodeEntities, oneLine } from "@/modules/sources/text";

/**
 * Leitura dos e-mails de alerta de vagas (LinkedIn, Indeed, Gupy, Catho, InfoJobs, Vagas.com,
 * Glassdoor e quadros oficiais de empresas). Só reconhece os links de vagas, o título e o resumo
 * que o próprio link traz (empresa, local); o resto do e-mail é descartado e nunca é guardado.
 */

export interface AlertJob {
  /** Site de origem ("linkedin", "gupy"...). */
  site: string;
  /** Identificador da vaga no site. */
  id: string;
  /** Endereço limpo da vaga (sem rastreamento). */
  url: string;
  /** Título da vaga, quando o alerta traz. */
  title: string | null;
  /** Resumo do cartão da vaga no alerta (empresa, local...), quando houver. */
  detail: string | null;
}

export const ALERT_SITES: Record<string, string> = {
  linkedin: "LinkedIn",
  indeed: "Indeed",
  gupy: "Gupy",
  catho: "Catho",
  infojobs: "InfoJobs",
  vagas: "Vagas.com",
  glassdoor: "Glassdoor",
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workday: "Workday",
  smartrecruiters: "SmartRecruiters",
  workable: "Workable",
  recruitee: "Recruitee",
  personio: "Personio",
};

/** Limites de leitura: e-mails maiores que isso são cortados (alertas reais têm bem menos). */
export const ALERT_HTML_MAX = 800_000;
export const ALERT_TEXT_MAX = 300_000;
export const ALERT_JOBS_MAX = 100;
const ANCHORS_MAX = 3000;
const ANCHOR_TEXT_MAX = 4000;

interface Rule {
  site: string;
  match: (url: URL) => { id: string; url: string } | null;
}

const hostOf = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");

/** A Gupy usa /jobs/123 e também /job/<base64 de {"jobId":123,...}>. */
function gupyJobId(segment: string): string | null {
  if (/^\d{4,}$/.test(segment)) return segment;
  try {
    const b64 = decodeURIComponent(segment).replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(b64)) as { jobId?: unknown };
    const id = typeof json.jobId === "number" || typeof json.jobId === "string" ? String(json.jobId) : "";
    return /^\d{4,}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

const RULES: Rule[] = [
  {
    site: "linkedin",
    match: (u) => {
      if (!/(^|\.)linkedin\.com$/.test(hostOf(u))) return null;
      const id = /\/jobs\/view\/(?:[^/]*-)?(\d{6,})(?:\/|$)/.exec(u.pathname)?.[1] ?? u.searchParams.get("currentJobId");
      return id && /^\d{6,}$/.test(id) ? { id, url: `https://www.linkedin.com/jobs/view/${id}/` } : null;
    },
  },
  {
    site: "indeed",
    match: (u) => {
      const h = hostOf(u);
      if (!/(^|\.)indeed\.(com|com\.br|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h)) return null;
      const jk = u.searchParams.get("jk") ?? u.searchParams.get("vjk");
      if (!jk || !/^[a-f0-9]{12,20}$/i.test(jk)) return null;
      // Links de clique (cts./click.) não dizem o país; o Indeed redireciona pelo jk.
      const site = /^(cts|click|engage|link)\./.test(h) ? "br.indeed.com" : h;
      return { id: jk.toLowerCase(), url: `https://${site}/viewjob?jk=${jk.toLowerCase()}` };
    },
  },
  {
    site: "gupy",
    match: (u) => {
      const h = hostOf(u);
      if (!h.endsWith(".gupy.io") || h === "login.gupy.io") return null;
      const m = /^\/jobs?\/([^/?#]+)/.exec(u.pathname);
      const id = m ? gupyJobId(m[1]!) : null;
      if (!id) return null;
      // O portal lista vagas de várias empresas: o endereço original é mantido.
      return { id, url: h === "portal.gupy.io" ? `https://portal.gupy.io${u.pathname}` : `https://${h}/jobs/${id}` };
    },
  },
  {
    site: "catho",
    match: (u) => {
      if (hostOf(u) !== "catho.com.br") return null;
      const m = /^\/vagas\/([^/]+)\/(\d{4,})/.exec(u.pathname);
      return m ? { id: m[2]!, url: `https://www.catho.com.br/vagas/${m[1]}/${m[2]}/` } : null;
    },
  },
  {
    site: "infojobs",
    match: (u) => {
      if (hostOf(u) !== "infojobs.com.br") return null;
      const m = /^\/[^/]*__(\d{4,})\.aspx$/i.exec(u.pathname);
      return m ? { id: m[1]!, url: `https://www.infojobs.com.br${u.pathname}` } : null;
    },
  },
  {
    site: "vagas",
    match: (u) => {
      if (hostOf(u) !== "vagas.com.br") return null;
      const m = /^\/vagas\/v(\d{4,})(\/[^?#]*)?/.exec(u.pathname);
      return m ? { id: m[1]!, url: `https://www.vagas.com.br/vagas/v${m[1]}${m[2] ?? ""}` } : null;
    },
  },
  {
    site: "glassdoor",
    match: (u) => {
      const h = hostOf(u);
      if (!/(^|\.)glassdoor\.(com|com\.br|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h)) return null;
      const id = u.searchParams.get("jl") ?? u.searchParams.get("jobListingId");
      if (!id || !/^\d{5,}$/.test(id)) return null;
      const site = /^(click|link|e|email)\./.test(h) ? "glassdoor.com.br" : h;
      return { id, url: `https://www.${site}/job-listing/?jl=${id}` };
    },
  },
  {
    site: "greenhouse",
    match: (u) => {
      const h = hostOf(u);
      if (h !== "boards.greenhouse.io" && h !== "job-boards.greenhouse.io" && h !== "job-boards.eu.greenhouse.io") return null;
      const m = /^\/([^/]+)\/jobs\/(\d{4,})/.exec(u.pathname);
      return m ? { id: `${m[1]}:${m[2]}`, url: `https://${h === "boards.greenhouse.io" ? "job-boards.greenhouse.io" : h}/${m[1]}/jobs/${m[2]}` } : null;
    },
  },
  {
    site: "lever",
    match: (u) => {
      const h = hostOf(u);
      if (h !== "jobs.lever.co" && h !== "jobs.eu.lever.co") return null;
      const m = /^\/([^/]+)\/([0-9a-f-]{36})/i.exec(u.pathname);
      return m ? { id: m[2]!.toLowerCase(), url: `https://${h}/${m[1]}/${m[2]!.toLowerCase()}` } : null;
    },
  },
  {
    site: "ashby",
    match: (u) => {
      if (hostOf(u) !== "jobs.ashbyhq.com") return null;
      const m = /^\/([^/]+)\/([0-9a-f-]{36})/i.exec(u.pathname);
      return m ? { id: m[2]!.toLowerCase(), url: `https://jobs.ashbyhq.com/${m[1]}/${m[2]!.toLowerCase()}` } : null;
    },
  },
  {
    site: "workday",
    match: (u) => {
      const h = hostOf(u);
      if (!h.endsWith(".myworkdayjobs.com")) return null;
      const m = /\/job\/[^?#]*_([A-Za-z0-9-]{4,})\/?$/.exec(u.pathname);
      return m ? { id: `${h.split(".")[0]}:${m[1]}`, url: `https://${h}${u.pathname.replace(/\/$/, "")}` } : null;
    },
  },
  {
    site: "smartrecruiters",
    match: (u) => {
      if (hostOf(u) !== "jobs.smartrecruiters.com") return null;
      const m = /^\/([^/]+)\/(\d{6,})/.exec(u.pathname);
      return m ? { id: m[2]!, url: `https://jobs.smartrecruiters.com/${m[1]}/${m[2]}` } : null;
    },
  },
  {
    site: "workable",
    match: (u) => {
      if (hostOf(u) !== "apply.workable.com") return null;
      const m = /^\/(?:[^/]+\/)?j\/([0-9A-F]{6,16})(?:\/|$)/i.exec(u.pathname);
      return m ? { id: m[1]!.toUpperCase(), url: `https://apply.workable.com/j/${m[1]!.toUpperCase()}` } : null;
    },
  },
  {
    site: "recruitee",
    match: (u) => {
      const h = hostOf(u);
      if (!/^[a-z0-9-]+\.recruitee\.com$/.test(h)) return null;
      const m = /^\/o\/([^/]+)/.exec(u.pathname);
      return m ? { id: `${h.split(".")[0]}:${m[1]!.toLowerCase()}`, url: `https://${h}/o/${m[1]}` } : null;
    },
  },
  {
    site: "personio",
    match: (u) => {
      const h = hostOf(u);
      if (!/^[a-z0-9-]+\.jobs\.personio\.(de|com)$/.test(h)) return null;
      const m = /^\/job\/(\d{4,})(?:\/|$)/.exec(u.pathname);
      return m ? { id: `${h.split(".")[0]}:${m[1]}`, url: `https://${h}/job/${m[1]}` } : null;
    },
  },
];

/**
 * Links de rastreamento às vezes carregam o destino num parâmetro (url=, u=, dest=...).
 * O Farol nunca segue redirecionamentos: um link que esconde o destino não é reconhecido.
 */
function candidates(raw: string): URL[] {
  const out: URL[] = [];
  let current: string | null = raw;
  for (let depth = 0; current && depth < 3; depth++) {
    let u: URL;
    try {
      u = new URL(current);
    } catch {
      break;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") break;
    out.push(u);
    current = null;
    for (const value of u.searchParams.values())
      if (/^https?:\/\//i.test(value)) {
        current = value;
        break;
      }
  }
  return out;
}

/** Endereço de uma vaga conhecida, ou null. */
export function matchJobUrl(raw: string): { site: string; id: string; url: string } | null {
  if (raw.length > 8000) return null;
  for (const u of candidates(raw))
    for (const rule of RULES) {
      const m = rule.match(u);
      if (m) return { site: rule.site, ...m };
    }
  return null;
}

/** Textos de botão e marcadores que não são título nem resumo de vaga. */
const NOISE =
  /^(ver( a)? vaga|ver mais|ver todas?( as vagas)?|veja( mais)?|see (job|more|all)( jobs)?|view( job| all| more)?( jobs)?|apply( now)?|easy apply|candidatura simplificada|candidat(e|ar)(-se)?( agora)?|inscrev(a|er)(-se)?( agora)?|saiba mais|learn more|mais detalhes|detalhes|details|confira|acessar|abrir|open|clique aqui|click here|novo|nova|new|promovida|promoted|patrocinad[ao]|sponsored|recrutando ativamente|actively recruiting|há \d+ (minutos?|horas?|dias?|semanas?)|\d+ (minutes?|hours?|days?|weeks?) ago|\d+ (candidaturas?|applicants?)|vagas? (semelhantes|parecidas)|similar jobs)[.!]?$/i;

function usefulLine(line: string): boolean {
  return line.length >= 2 && line.length <= 200 && !NOISE.test(line) && !/^https?:\/\//i.test(line) && !/@/.test(line);
}

const BLOCK_BREAK = /<\s*\/?\s*(br|p|div|td|tr|li|h[1-6]|table)\b[^>]{0,500}>/gi;

/** Linhas de texto de um trecho de HTML (o conteúdo de um link). */
function anchorLines(innerHtml: string): string[] {
  const text = decodeEntities(innerHtml.replace(BLOCK_BREAK, "\n").replace(/<[^>]{0,8000}>/g, " "));
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Título e resumo do cartão de uma vaga a partir das linhas do link. */
function titleAndDetail(lines: string[]): { title: string | null; detail: string | null } {
  const useful = lines.filter(usefulLine);
  const first = useful[0];
  if (!first || first.length < 4 || first.length > 160) return { title: null, detail: null };
  const rest = useful.slice(1, 4).filter((l) => l !== first);
  return { title: oneLine(first, 160), detail: rest.length ? oneLine(rest.join(" · "), 300) : null };
}

/** Vagas citadas num e-mail de alerta (HTML e/ou texto). No máximo 100 por e-mail. */
export function extractAlertJobs(html: string | null | undefined, text?: string | null): AlertJob[] {
  const found = new Map<string, AlertJob>();
  const add = (href: string, info: { title: string | null; detail: string | null }) => {
    const m = matchJobUrl(decodeEntities(href.trim()));
    if (!m) return;
    const key = `${m.site}:${m.id}`;
    const prev = found.get(key);
    if (!prev) {
      if (found.size < ALERT_JOBS_MAX) found.set(key, { ...m, ...info });
      return;
    }
    // O primeiro título encontrado vale (os alertas repetem o link no logotipo e no botão).
    if (!prev.title && info.title) prev.title = info.title;
    if (info.detail && (!prev.detail || info.detail.length > prev.detail.length)) prev.detail = info.detail;
  };

  // Links do HTML: a tag de abertura e o texto até o fechamento (ou até o próximo link).
  const source = (html ?? "").slice(0, ALERT_HTML_MAX);
  const lower = source.toLowerCase();
  const openTag = /<a\b[^>]{0,8000}>/gi;
  let match: RegExpExecArray | null;
  let anchors = 0;
  while ((match = openTag.exec(source)) && anchors++ < ANCHORS_MAX) {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[0]);
    const value = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!value) continue;
    const start = match.index + match[0].length;
    let end = lower.indexOf("</a", start);
    const nextOpen = lower.indexOf("<a ", start);
    if (end < 0 || (nextOpen >= 0 && nextOpen < end)) end = nextOpen >= 0 ? nextOpen : start;
    const inner = source.slice(start, Math.min(end, start + ANCHOR_TEXT_MAX));
    add(value, titleAndDetail(anchorLines(inner)));
  }

  // Endereços soltos no texto: o título é o que vem antes do endereço na mesma linha ("Cargo: https://...").
  const plain = (text ?? "").slice(0, ALERT_TEXT_MAX);
  if (!html && /<a\b/i.test(plain)) return extractAlertJobs(plain, null);
  let urls = 0;
  for (const line of plain.split(/\r?\n/)) {
    for (const u of line.matchAll(/https?:\/\/[^\s<>"')\]]{1,2000}/g)) {
      if (urls++ > ANCHORS_MAX) break;
      const before = line
        .slice(0, u.index)
        .replace(/[\s:–—|>(-]+$/, "")
        .trim();
      add(u[0], { title: usefulLine(before) && before.length >= 4 && before.length <= 160 ? before : null, detail: null });
    }
  }

  return [...found.values()];
}
