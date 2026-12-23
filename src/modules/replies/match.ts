import { matchJobUrl } from "@/modules/alerts/parse";
import { jobKey } from "@/modules/applications/job-key";
import { isPreparing, type Stage } from "@/modules/applications/stages";
import { companyKey, titleKey } from "@/modules/sources/normalize";
import { containsPhrase, normalizeText } from "@/modules/sources/text";
import type { Evidence, ReplyKind, Warning } from "./catalog";
import { aboutHiring, aboutOwnProcess, classifyReply } from "./classify";
import { parseAddress, senderVerified, type Address, type IncomingMessage } from "./message";
import { companyDomain, isAlertSender, rootDomain, siteOf } from "./senders";

/**
 * Liga uma mensagem à candidatura de que ela fala. Cada indício vale pontos; sem pontos bastantes, a
 * mensagem é descartada, e com duas candidaturas parecidas a escolha fica com a pessoa.
 */

/** O que se sabe de cada candidatura para reconhecer uma resposta. */
export interface ApplicationClues {
  id: string;
  stage: Stage;
  title: string;
  company: string | null;
  jobUrl: string;
  applyUrl: string | null;
  platform: string | null;
  /** Quando foi enviada ou, se ainda está em preparação, quando foi criada. */
  since: Date;
  /** Candidatura por e-mail: para onde foi e com que assunto. */
  emailTo: string | null;
  emailSubject: string | null;
}

const POINTS: Record<Evidence, number> = {
  conversation: 5,
  address: 5,
  job_link: 5,
  domain: 4,
  name_domain: 4,
  company_sender: 3,
  title_subject: 3,
  company_subject: 2,
  platform: 2,
  title_text: 2,
  company_text: 1,
  ats: 1,
};
/** Indícios de quem enviou. Só o conteúdo não basta: um amigo também cita a empresa e a vaga. */
const IDENTITY: readonly Evidence[] = ["conversation", "address", "domain", "name_domain"];
const SENDER: readonly Evidence[] = [...IDENTITY, "company_sender", "platform", "ats"];
const COMPANY: readonly Evidence[] = ["company_sender", "company_subject", "company_text"];
const TITLE: readonly Evidence[] = ["title_subject", "title_text"];

const ENOUGH = 4;
/** Vantagem que decide sozinha entre duas candidaturas. */
const LEAD = 2;
const MAX_CANDIDATES = 6;
/** Quem registra a candidatura uns dias depois ainda recebe a confirmação da data certa. */
const EARLY_MS = 3 * 86_400_000;

/** Nomes de empresa que também são palavras comuns: no assunto ou no texto, não provam nada sozinhos. */
export const COMMON_WORDS = new Set(
  ("next will open team one move get stone global digital inter smart now go work works job jobs career careers talent people person start up us we you hr tech data cloud code online network " +
    "sim mais bem vaga vagas novo nova casa vida rede hoje agora equipe pessoas talento talentos trabalho empresa brasil brazil confidencial confidential recruiter recruiting recrutamento").split(" "),
);

/** Descrições que o domínio costuma deixar de fora: "Acme Tecnologia" usa acme.com. */
const DESCRIPTOR =
  /^(?:tecnologia|technology|technologies|tech|brasil|brazil|do|da|de|the|software|softwares|sistemas|systems|solucoes|solutions|digital|bank|banco|labs?|consultoria|consulting|studios?|games|health|saude|energia|energy|servicos|services|internacional|international|global|participacoes|industria|comercio|educacao|education|media|pagamentos|payments|ai|io|hq)$/;
const DOMAIN_AFFIX = /(?:careers?|carreiras?|jobs|vagas|talents?|talentos|people|mail|email|group|grupo|brasil|brazil|br|inc|hq|app|team|tech|digital|online|rh|hr)$/;

/** O domínio de quem enviou é o nome da empresa? "acme.com.br", "acmecareers.com", "grupo-acme.com". */
export function domainNames(domain: string, company: string | null): boolean {
  const words = companyKey(company).split(" ").filter(Boolean);
  const label = rootDomain(domain).split(".")[0]!.replace(/-/g, "");
  if (!words.length || label.length < 2) return false;
  const short = [...words];
  while (short.length > 1 && DESCRIPTOR.test(short.at(-1)!)) short.pop();
  while (short.length > 1 && /^(?:the|grupo|banco)$/.test(short[0]!)) short.shift();
  const names = new Set([words.join(""), short.join("")]);
  const bare = label.replace(/^(?:grupo|banco|get|use|go|the|join)(?=.{3})/, "").replace(DOMAIN_AFFIX, "");
  return names.has(label) || (bare.length >= 3 && names.has(bare));
}

/** Formas em que o cargo costuma aparecer: inteiro e sem o que vem depois do traço ou do parêntese. */
export function titleForms(title: string): string[] {
  const whole = titleKey(title);
  const first = normalizeText(title.split(/\s[-–—|•·]\s|[([/,]/)[0] ?? "");
  return [...new Set([whole, first])].filter((t) => t.length >= 3);
}
const specific = (form: string) => form.includes(" ");

/** Nome comparável, também sem o que vem entre parênteses. */
export const companyForms = (company: string | null) => [...new Set([companyKey(company), companyKey(company?.replace(/\([^)]*\)/g, " "))])].filter((c) => c.length >= 2);

const LINK = /https?:\/\/[^\s<>"')\]]+/g;
const plainSubject = (s: string) => normalizeText(s.replace(/^\s*(?:(?:re|res|enc|fw|fwd|aw|wg|tr|rv)\s*(?:\[\d+\])?\s*:\s*)+/i, ""));

interface Reading {
  sender: Address | null;
  replyTo: Address | null;
  site: ReturnType<typeof siteOf> | null;
  /** Falso quando o serviço de e-mail não conseguiu confirmar quem enviou. */
  trusted: boolean;
  senderName: string;
  subject: string;
  isReply: boolean;
  text: string;
  jobs: Set<string>;
}

function read(message: IncomingMessage): Reading {
  const sender = parseAddress(message.from);
  const jobs = new Set<string>();
  for (const m of message.text.matchAll(LINK)) {
    const url = m[0].replace(/[.,;:!?*_]+$/, "");
    const key = matchJobUrl(url) || /gh_jid=|\/(?:jobs?|vagas?|careers?)\//i.test(url) ? jobKey(url)?.key : null;
    if (key) jobs.add(key);
  }
  return {
    sender,
    replyTo: parseAddress(message.replyTo),
    site: sender ? siteOf(sender.domain) : null,
    trusted: !sender || senderVerified(message.authentication, sender.domain) !== false,
    // O nome e a parte antes do @: "acme@mail.gupy.io".
    senderName: normalizeText(sender ? `${sender.name} ${sender.address.split("@")[0]}` : message.from),
    subject: normalizeText(message.subject),
    isReply: /^\s*(?:re|res|aw|rv|r)\s*(?:\[\d+\])?\s*:/i.test(message.subject),
    text: normalizeText(message.text),
    jobs,
  };
}

const host = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

function evidenceFor(r: Reading, app: ApplicationClues): Evidence[] {
  const found: Evidence[] = [];
  const add = (e: Evidence, when: boolean | undefined | null) => when && found.push(e);
  const emailTo = parseAddress(app.emailTo);

  const subject = app.emailSubject ? plainSubject(app.emailSubject) : "";
  add("conversation", r.isReply && subject.length >= 8 && r.subject.endsWith(subject));
  if (r.trusted && r.sender) {
    const senders = [r.sender, r.replyTo].filter((a) => a !== null);
    add("address", emailTo && senders.some((a) => a.address === emailTo.address));
    const own = new Set([host(app.jobUrl), host(app.applyUrl), emailTo?.domain].map(companyDomain).filter((d) => d !== null));
    const theirs = senders.filter((a) => siteOf(a.domain).kind === "own").map((a) => rootDomain(a.domain));
    if (!found.includes("address")) {
      if (theirs.some((d) => own.has(d))) found.push("domain");
      else add("name_domain", theirs.some((d) => domainNames(d, app.company)));
    }
    if (r.site?.kind === "system" || r.site?.kind === "board") add(r.site.platform !== null && r.site.platform === app.platform ? "platform" : "ats", true);
  }
  add("job_link", r.jobs.size > 0 && [app.jobUrl, app.applyUrl].some((url) => url && r.jobs.has(jobKey(url)?.key ?? "")));

  const titles = titleForms(app.title);
  if (titles.some((t) => containsPhrase(r.subject, t))) found.push("title_subject");
  else add("title_text", titles.some((t) => specific(t) && containsPhrase(r.text, t)));

  const names = companyForms(app.company);
  add("company_sender", names.some((n) => containsPhrase(r.senderName, n)));
  if (!names.every((n) => COMMON_WORDS.has(n)) || found.some((e) => e === "company_sender" || TITLE.includes(e))) {
    add("company_subject", names.some((n) => containsPhrase(r.subject, n)));
    add("company_text", names.some((n) => containsPhrase(r.text, n)));
  }
  return found;
}

const has = (found: readonly Evidence[], among: readonly Evidence[]) => found.some((e) => among.includes(e));

/** Indícios bastantes para dizer que a mensagem é sobre esta candidatura? */
function convincing(found: Evidence[], score: number, r: Reading, app: ApplicationClues): boolean {
  if (score < ENOUGH) return false;
  if (found.includes("job_link") || found.includes("conversation")) return true;
  // Um sistema escreve em nome de muitas empresas: precisa citar a desta vaga.
  if (r.site?.kind === "system" || r.site?.kind === "board") return has(found, COMPANY) || (!companyKey(app.company) && has(found, TITLE));
  // Consultoria ou recrutador com endereço próprio: vale quando cita a empresa e a vaga.
  return has(found, SENDER) || (has(found, COMPANY) && has(found, TITLE));
}

export interface ReplyMatch {
  applicationId: string;
  score: number;
  evidence: Evidence[];
}

export interface RecognizedReply {
  kind: ReplyKind;
  /** Do mais provável para o menos. Com mais de uma, a pessoa escolhe. */
  matches: ReplyMatch[];
  warnings: Warning[];
  sender: Address | null;
}

/** Só por quem enviou e pelo assunto: vale abrir o texto desta mensagem? */
export function worthOpening(header: Pick<IncomingMessage, "from" | "replyTo" | "subject">, applications: readonly ApplicationClues[]): boolean {
  const r = read({ ...header, id: "", text: "", receivedAt: new Date(0) });
  if (!r.sender || isAlertSender(r.sender.address)) return false;
  if (r.site?.kind === "system" || aboutOwnProcess(header.subject, "") || classifyReply(header.subject, "") !== "other") return true;
  return applications.some((app) => evidenceFor(r, app).some((e) => e !== "ats" && e !== "platform"));
}

/** A mensagem parece resposta a alguma destas candidaturas? Nulo: não é com elas, e nada é guardado. */
export function recognizeReply(message: IncomingMessage, applications: readonly ApplicationClues[]): RecognizedReply | null {
  const r = read(message);
  if (!r.sender || isAlertSender(r.sender.address)) return null;
  const kind = classifyReply(message.subject, message.text);
  // Sites de vagas mandam de tudo: só vale o que é claramente sobre uma candidatura.
  if (kind === "other" && r.site?.kind === "board") return null;
  const hiring = aboutHiring(message.subject, message.text);
  const own = aboutOwnProcess(message.subject, message.text);

  const all: (ReplyMatch & { preparing: boolean })[] = [];
  for (const app of applications) {
    const evidence = evidenceFor(r, app);
    const sure = evidence.includes("job_link") || evidence.includes("conversation");
    if (!sure && message.receivedAt.getTime() < app.since.getTime() - EARLY_MS) continue;
    const score = evidence.reduce((sum, e) => sum + POINTS[e], 0);
    if (!convincing(evidence, score, r, app)) continue;
    // Quem também é cliente da empresa recebe propaganda e boletos do mesmo endereço.
    const context = has(evidence, TITLE) || evidence.includes("conversation") || evidence.includes("address");
    if (kind === "other" ? !(context || own) || !(has(evidence, IDENTITY) || score >= ENOUGH + 1) : !(context || hiring || r.site?.kind === "system")) continue;
    all.push({ applicationId: app.id, score, evidence, preparing: isPreparing(app.stage) });
  }
  if (!all.length) return null;
  // Entre uma enviada e outra ainda em preparação, a resposta é da enviada.
  const sent = all.filter((m) => !m.preparing);
  const ranked = (sent.length ? sent : all).sort((a, b) => b.score - a.score);
  const close = ranked.filter((m) => ranked[0]!.score - m.score < LEAD).slice(0, MAX_CANDIDATES);

  const warnings: Warning[] = [];
  if (message.spam) warnings.push("spam");
  if (!r.trusted) warnings.push("unverified");
  // Golpes de falsa vaga costumam usar o nome da empresa num endereço comum.
  if (r.site?.kind === "personal" && !close.some((m) => m.evidence.includes("address"))) warnings.push("personal");
  return { kind, matches: close.map(({ applicationId, score, evidence }) => ({ applicationId, score, evidence })), warnings, sender: r.sender };
}
