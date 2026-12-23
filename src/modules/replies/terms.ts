import { companyDomain, RECRUITING_DOMAINS } from "./senders";
import { COMMON_WORDS, companyForms, type ApplicationClues } from "./match";
import { parseAddress } from "./message";

/**
 * O que procurar no Gmail, a partir das candidaturas acompanhadas. São buscas, não a caixa inteira: a
 * empresa em quem enviou ou no assunto, junto de palavras de seleção de pessoal; os sistemas de
 * recrutamento citando a empresa; e a conversa dos e-mails de candidatura enviados.
 */

export const LOOKBACK_DAYS = 14;
const QUERY_MAX = 1_400;
export const QUERIES_MAX = 12;

const PERIOD = `newer_than:${LOOKBACK_DAYS}d -from:me`;
const VOCABULARY =
  '{candidatura "processo seletivo" entrevista vaga recrutamento currículo "your application" "applying to" "applied for" interview recruiting postulación "proceso de selección" candidature entretien Bewerbung Vorstellungsgespräch colloquio}';

/** Texto entre aspas para a busca, sem os sinais que ela interpreta. */
function quoted(value: string, max = 60): string | null {
  const clean = value.replace(/["\\{}()[\]:]/g, " ").replace(/\s+/g, " ").trim();
  const cut = clean.length > max ? clean.slice(0, clean.lastIndexOf(" ", max) > 10 ? clean.lastIndexOf(" ", max) : max) : clean;
  return cut.length >= 2 ? `"${cut}"` : null;
}

/** Junta os itens em grupos "{a b c}" (qualquer um deles), cada um dentro do tamanho de uma busca. */
function grouped(items: string[], build: (group: string) => string): string[] {
  const out: string[] = [];
  let group: string[] = [];
  const close = () => {
    if (group.length) out.push(build(`{${group.join(" ")}}`));
    group = [];
  };
  for (const item of new Set(items)) {
    if (group.length && build(`{${[...group, item].join(" ")}}`).length > QUERY_MAX) close();
    group.push(item);
  }
  close();
  return out;
}

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname : null;
  } catch {
    return null;
  }
};

/** Buscas na sintaxe do Gmail, da mais específica para a mais ampla. */
export function gmailSearches(applications: readonly ApplicationClues[]): string[] {
  const addresses: string[] = [];
  const subjects: string[] = [];
  const senders: string[] = [];
  const names: string[] = [];
  for (const app of applications) {
    const to = parseAddress(app.emailTo);
    if (to) addresses.push(`from:${to.address}`);
    const subject = app.emailSubject && quoted(app.emailSubject, 80);
    if (subject && subject.includes(" ")) subjects.push(`subject:${subject}`);
    for (const host of [hostOf(app.jobUrl), hostOf(app.applyUrl), to?.domain]) {
      const domain = companyDomain(host);
      if (domain) senders.push(`from:${domain}`);
    }
    const company = app.company && quoted(app.company.replace(/\([^)]*\)/g, " "));
    if (company) {
      senders.push(`from:${company}`);
      // "Next" no assunto traria "Next steps" de qualquer empresa.
      if (!companyForms(app.company).every((c) => COMMON_WORDS.has(c))) senders.push(`subject:${company}`);
      names.push(company);
    } else {
      const title = quoted(app.title);
      if (title?.includes(" ")) names.push(title);
    }
  }
  const systems = `{${RECRUITING_DOMAINS.map((d) => `from:${d}`).join(" ")}}`;
  return [
    ...grouped(addresses, (g) => `${PERIOD} ${g}`),
    ...grouped(subjects, (g) => `${PERIOD} ${g}`),
    ...grouped(senders, (g) => `${PERIOD} ${g} ${VOCABULARY}`),
    ...grouped(names, (g) => `${PERIOD} ${g} ${systems}`),
  ].slice(0, QUERIES_MAX);
}
