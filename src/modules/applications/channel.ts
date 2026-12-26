import { noFetchSite } from "@/modules/opportunities/no-fetch";
import { normalizeText } from "@/modules/sources/text";
import { FEED_SOURCES, QUERY_SOURCES } from "@/modules/sources/types";

/**
 * Por onde a candidatura é feita, a partir do endereço e do texto da vaga:
 *  - FORM: formulário da empresa, sem login (Greenhouse, Lever, Ashby, sites de carreira);
 *  - PORTAL: site em que a pessoa entra com a própria conta (Gupy, LinkedIn, Workday...);
 *  - EMAIL: o anúncio pede o currículo por e-mail.
 */

export type Channel = "FORM" | "PORTAL" | "EMAIL";

/** O que a extensão pode fazer no site: preencher os campos ou só mostrar os textos para copiar. */
export type FillMode = "fill" | "copy";

export interface PlatformInfo {
  key: string;
  label: string;
  channel: Channel;
  fill: FillMode;
  /** O que o Farol faz ali e o que fica com a pessoa. */
  help: string;
}

interface PlatformRule extends PlatformInfo {
  hosts: RegExp;
}

const LOGIN_HELP = "Você entra com a sua conta. O Farol preenche os dados e as perguntas objetivas; testes, aceites e o botão Enviar são seus.";
const COPY_HELP = "Os termos deste site não permitem automação: o Farol só deixa os textos prontos para você copiar.";
const FORM_HELP = "O Farol preenche o formulário da página. Se o site pedir login, teste, CAPTCHA ou aceite, essa parte é sua.";

const PLATFORMS: PlatformRule[] = [
  {
    key: "greenhouse",
    label: "Greenhouse",
    channel: "FORM",
    fill: "fill",
    hosts: /(^|\.)greenhouse\.io$/,
    help: "Formulário sem login, protegido por CAPTCHA. O Farol lê as perguntas antes, preenche tudo e você clica em Enviar.",
  },
  {
    key: "lever",
    label: "Lever",
    channel: "FORM",
    fill: "fill",
    hosts: /^jobs\.(eu\.)?lever\.co$/,
    help: "Formulário sem login, protegido por CAPTCHA. O Farol preenche tudo e você clica em Enviar.",
  },
  {
    key: "ashby",
    label: "Ashby",
    channel: "FORM",
    fill: "fill",
    hosts: /^jobs\.ashbyhq\.com$/,
    help: "Formulário sem login, protegido por CAPTCHA. O Farol preenche tudo e você clica em Enviar.",
  },
  { key: "smartrecruiters", label: "SmartRecruiters", channel: "FORM", fill: "fill", hosts: /(^|\.)smartrecruiters\.com$/, help: FORM_HELP },
  { key: "workable", label: "Workable", channel: "FORM", fill: "fill", hosts: /(^|\.)workable\.com$/, help: FORM_HELP },
  { key: "recruitee", label: "Recruitee", channel: "FORM", fill: "fill", hosts: /\.recruitee\.com$/, help: FORM_HELP },
  { key: "personio", label: "Personio", channel: "FORM", fill: "fill", hosts: /\.jobs\.personio\.(de|com)$/, help: FORM_HELP },
  { key: "gupy", label: "Gupy", channel: "PORTAL", fill: "fill", hosts: /(^|\.)gupy\.io$/, help: LOGIN_HELP },
  { key: "workday", label: "Workday", channel: "PORTAL", fill: "fill", hosts: /(^|\.)(myworkdayjobs|myworkdaysite)\.com$/, help: LOGIN_HELP },
  { key: "iel", label: "IEL Carreiras", channel: "PORTAL", fill: "fill", hosts: /(^|\.)(iel\.org\.br|ielpr\.com\.br)$/, help: LOGIN_HELP },
  {
    key: "un",
    label: "Inspira, da ONU",
    channel: "PORTAL",
    fill: "fill",
    hosts: /(^|\.)un\.org$/,
    help: "Você entra com a sua conta e monta lá o histórico profissional que a ONU pede. O Farol preenche o que reconhecer; testes, declarações e o envio são seus. A ONU não cobra nada em nenhuma etapa.",
  },
  { key: "linkedin", label: "LinkedIn", channel: "PORTAL", fill: "copy", hosts: /(^|\.)linkedin\.com$/, help: COPY_HELP },
  { key: "indeed", label: "Indeed", channel: "PORTAL", fill: "copy", hosts: /(^|\.)indeed\.[a-z.]+$/, help: COPY_HELP },
  { key: "glassdoor", label: "Glassdoor", channel: "PORTAL", fill: "copy", hosts: /(^|\.)glassdoor\.[a-z.]+$/, help: COPY_HELP },
  {
    key: "github",
    label: "GitHub",
    channel: "PORTAL",
    fill: "copy",
    hosts: /^github\.com$/,
    help: "A publicação diz como se candidatar. O Farol não escreve no GitHub, e os comentários de lá são públicos: não deixe os seus dados neles.",
  },
];

/** Site da própria empresa (ou de outro sistema de vagas): dá para preencher, mas pode pedir login. */
export const COMPANY_SITE: PlatformInfo = {
  key: "site",
  label: "Site da vaga",
  channel: "FORM",
  fill: "fill",
  help: FORM_HELP,
};

/** "no Greenhouse", "na Gupy", "no site da empresa ou do anúncio". */
export function atSite(site: PlatformInfo): string {
  if (site.key === COMPANY_SITE.key) return "no site da empresa ou do anúncio";
  return `${site.key === "gupy" ? "na" : "no"} ${site.label}`;
}

const AGGREGATORS = new Set<string>([...FEED_SOURCES, ...QUERY_SOURCES]);

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Regras do site em que a página está. Sites que proíbem automação ficam sempre em "copy". */
export function platformOf(url: string): PlatformInfo {
  const host = hostOf(url);
  if (!host) return COMPANY_SITE;
  const known = PLATFORMS.find((p) => p.hosts.test(host));
  if (known) return known;
  const blocked = noFetchSite(host);
  if (blocked) return { key: "blocked", label: blocked, channel: "PORTAL", fill: "copy", help: COPY_HELP };
  // Formulário do Greenhouse embutido no site da empresa ("?gh_jid=123").
  if (/[?&]gh_jid=\d+/.test(url)) return { ...PLATFORMS[0]!, help: `${PLATFORMS[0]!.help} O formulário fica dentro do site da empresa.` };
  return COMPANY_SITE;
}

export function platformInfo(key: string | null): PlatformInfo {
  return PLATFORMS.find((p) => p.key === key) ?? COMPANY_SITE;
}

/** Página do formulário, quando dá para saber pelo endereço da vaga. */
export function applyUrlFor(jobUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(jobUrl);
  } catch {
    return null;
  }
  const key = platformOf(jobUrl).key;
  const path = url.pathname.replace(/\/+$/, "");
  if (key === "lever" && !path.endsWith("/apply")) return `${url.origin}${path}/apply`;
  if (key === "ashby" && !path.endsWith("/application")) return `${url.origin}${path}/application`;
  return null;
}

export interface GreenhouseJobRef {
  board: string;
  jobId: string;
}

/** Quadro e número da vaga no Greenhouse, para ler as perguntas do formulário na API pública. */
export function greenhouseJob(jobUrl: string): GreenhouseJobRef | null {
  let url: URL;
  try {
    url = new URL(jobUrl);
  } catch {
    return null;
  }
  if (!/(^|\.)greenhouse\.io$/i.test(url.hostname)) return null;
  const m = /^\/([a-z0-9_-]+)\/jobs\/(\d+)/i.exec(url.pathname);
  if (m) return { board: m[1]!.toLowerCase(), jobId: m[2]! };
  // boards.greenhouse.io/embed/job_app?for=empresa&token=123
  const board = url.searchParams.get("for");
  const token = url.searchParams.get("token") ?? url.searchParams.get("gh_jid");
  return board && token && /^\d+$/.test(token) ? { board: board.toLowerCase(), jobId: token } : null;
}

// ───── E-mail de candidatura no texto do anúncio ─────

const EMAIL = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
/** Caixas que não recebem candidaturas: acessibilidade, privacidade, suporte, automáticas. */
const NOT_FOR_APPLICATIONS =
  /^(accommodations?|accessibility|acessibilidade|adjustments?|ada|disabilit\w*|privacy|privacidade|gdpr|lgpd|dpo|dataprotection|legal|juridico|compliance|security|seguranca|abuse|fraud\w*|no-?reply|nao-?responda|donotreply|support|suporte|help|ajuda|sac|ouvidoria|press|imprensa|media|marketing|vendas|sales|billing|financeiro|webmaster|postmaster|info-privacy)([._+-]|$)/i;
/** O anúncio precisa falar em mandar o currículo ou a candidatura, na frase do endereço ou logo antes. */
const APPLY_CONTEXT = /\b(curriculos?|curriculum|cvs?|resumes?|candidat\w*|inscric\w*|inscrev\w*|interessad\w*|apply|applying|applications?|portfolios?|bewerb\w*|lebenslauf|postul\w*)\b/;
const ASKS_RESUME = /\b(curriculos?|curriculum|cvs?|resumes?|lebenslauf)\b/;
/** Só "envie para" não basta num endereço geral: pode ser dúvida. Numa caixa de recrutamento, basta. */
const SEND_CONTEXT = /\b(envi\w+|encaminh\w+|mande|mandar|send|e ?mail (us|your))\b/;
const RECRUITING_BOX = /^(vagas?|jobs?|careers?|carreiras?|rh|hr|recrut\w*|recruit\w*|hiring|contrata\w*|talent\w*|selecao|curriculos?|cv|estagios?|people|gente|bewerbung\w*)([._+-]|@|\d)/;
/** O endereço serve para outra coisa: pedir acessibilidade, tratar de dados pessoais, denunciar golpe. */
const OTHER_PURPOSE =
  /\b(accommodations?|accessib\w*|acessibil\w*|reasonable adjustments?|adaptac\w*|privacy|privacidade|personal data|dados pessoais|data protection|golpes?|fraud\w*|scams?|scammers?|phishing|denunci\w*|(nao|do not|don t) (envi\w+|mand\w+|encaminh\w+|send))\b/;
/** Assuntos que só afastam o endereço quando a frase não pede o currículo. */
const SIDE_SUBJECT = /\b(disabilit\w*|deficien\w*|duvidas?|questions?|perguntas?|informac\w*|information)\b/;

export interface ApplicationEmail {
  email: string;
  /** Assunto que o anúncio pede, quando ele diz qual é. */
  subject: string | null;
}

/** Desfaz disfarces simples contra robôs: "vagas [at] empresa.com", "vagas (arroba) empresa.com". */
function plainEmails(text: string): string {
  return text.replace(/\s*[[(]\s*(?:at|arroba|@)\s*[\])]\s*/gi, "@").replace(/\s*[[(]\s*(?:dot|ponto)\s*[\])]\s*/gi, ".");
}

const SUBJECT = [
  /assunto(?:\s+do\s+e-?mail)?\s*(?:deve\s+ser|:|com|=)?\s*[“"'«]([^”"'»\n]{3,120})[”"'»]/i,
  /assunto(?:\s+do\s+e-?mail)?\s*:\s*([^\n.;]{3,120})/i,
  /subject(?:\s+line)?\s*(?:should\s+be|:|with|as)?\s*[“"'«]([^”"'»\n]{3,120})[”"'»]/i,
  /subject(?:\s+line)?\s*:\s*([^\n.;]{3,120})/i,
];

export function requestedSubject(text: string): string | null {
  for (const re of SUBJECT) {
    const m = re.exec(text);
    if (m) return m[1]!.replace(/\s+/g, " ").trim();
  }
  return null;
}

/**
 * E-mail para o qual o anúncio pede o currículo. Regra conservadora: o endereço precisa estar perto de
 * uma frase sobre candidatura, e caixas de acessibilidade, privacidade ou suporte nunca valem.
 */
export function findApplicationEmail(description: string | null): ApplicationEmail | null {
  if (!description) return null;
  const text = plainEmails(description);
  let best: { email: string; score: number } | null = null;
  for (const m of text.matchAll(EMAIL)) {
    const email = m[0].replace(/[.,;]+$/, "").toLowerCase();
    if (NOT_FOR_APPLICATIONS.test(email.slice(0, email.indexOf("@")))) continue;
    const { own, previous, before } = sentencesAround(text, m.index, m.index + m[0].length);
    const asksResume = ASKS_RESUME.test(own);
    if (OTHER_PURPOSE.test(own) || (!asksResume && SIDE_SUBJECT.test(own))) continue;
    const recruiting = RECRUITING_BOX.test(email);
    if (!APPLY_CONTEXT.test(own)) {
      if (OTHER_PURPOSE.test(previous) || SIDE_SUBJECT.test(previous)) continue;
      if (!APPLY_CONTEXT.test(before) && !(recruiting && SEND_CONTEXT.test(own))) continue;
    }
    // Caixas de recrutamento e menções diretas ao currículo pesam mais.
    const score = (recruiting ? 3 : 0) + (asksResume ? 2 : 0) + (SEND_CONTEXT.test(own) ? 1 : 0);
    if (!best || score > best.score) best = { email, score };
  }
  return best ? { email: best.email, subject: requestedSubject(text) } : null;
}

/** Título da parte que diz como se candidatar, nas publicações das comunidades. */
const HOW_TO_APPLY = /^(como (se )?(candidatar|aplicar|inscrever|participar)|(link|pagina|formulario) (da|de|para a?) ?(vaga|candidatura|inscricao|aplicacao)|candidat(ura|uras|e se)|inscri(coes|cao)|inscreva se|how to apply|apply)\b/;
/** Perfis, grupos e conversas não são a página da vaga. */
const NOT_A_FORM = /^https?:\/\/([^/]*\.)?(github\.com|linkedin\.com\/(in|company)|instagram\.com|facebook\.com|twitter\.com|x\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|discord\.(gg|com)|slack\.com)(\/|$)/i;

/** Página que a publicação indica para a candidatura: o primeiro endereço depois de "Como se candidatar". */
export function findApplicationLink(description: string | null): string | null {
  const lines = description?.split("\n") ?? [];
  for (const [i, line] of lines.entries()) {
    if (!HOW_TO_APPLY.test(normalizeText(line))) continue;
    for (const m of lines.slice(i, i + 8).join("\n").matchAll(/https?:\/\/[^\s<>()"']+/g)) {
      const url = m[0].replace(/[.,;:!?*_]+$/, "");
      if (hostOf(url) && !NOT_A_FORM.test(url)) return url;
    }
  }
  return null;
}

/** Frase em que o endereço aparece, a anterior e o trecho logo antes dele. */
function sentencesAround(text: string, start: number, end: number): { own: string; previous: string; before: string } {
  const head = text.slice(Math.max(0, start - 400), start).split(/[.!?;]\s+|\n+/);
  const tail = text.slice(end, end + 200).split(/[.!?;](?=\s|$)|\n/)[0] ?? "";
  return {
    own: normalizeText(`${head.at(-1) ?? ""} ${tail}`),
    previous: normalizeText(head.slice(0, -1).findLast((s) => s.trim()) ?? ""),
    before: normalizeText(text.slice(Math.max(0, start - 220), start)),
  };
}

export interface ChannelPlan {
  channel: Channel;
  platform: string | null;
  applyUrl: string | null;
  email: ApplicationEmail | null;
  /** A vaga está num site que só republica: o botão de lá leva ao formulário da empresa. */
  viaAggregator: boolean;
}

/** Canal da candidatura para uma vaga. */
export function planChannel(job: { url: string; source: string; description: string | null }): ChannelPlan {
  const page = platformOf(job.url);
  // GitHub, LinkedIn, Indeed: ali o Farol não preenche nada, e o anúncio pode mandar para um e-mail ou para outra página.
  const adOnly = page.fill === "copy";
  // Num sistema de vagas conhecido, o caminho é o formulário: e-mails no texto são de contato ou acessibilidade.
  const email = page.key === COMPANY_SITE.key || adOnly ? findApplicationEmail(job.description) : null;
  const link = adOnly && !email ? findApplicationLink(job.description) : null;
  const platform = link ? platformOf(link) : page;
  const known = platform.key !== COMPANY_SITE.key;
  return {
    channel: email ? "EMAIL" : platform.channel,
    platform: known ? platform.key : null,
    applyUrl: applyUrlFor(link ?? job.url) ?? link,
    email,
    viaAggregator: !known && AGGREGATORS.has(job.source),
  };
}
