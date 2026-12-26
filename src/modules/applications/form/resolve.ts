import { findBrazilState } from "@/lib/brazil";
import { countryName, EU_MEMBERS } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { toDateInput } from "@/lib/dates";
import { durationLabel, professionalMonths } from "@/modules/ai/digest";
import { workRightIn, type WorkRight } from "@/modules/eligibility/work-rights";
import { mentionedLanguages } from "@/modules/sources/classify";
import { companyKey } from "@/modules/sources/normalize";
import { parseLocation } from "@/modules/sources/location";
import { containsPhrase, normalizeText } from "@/modules/sources/text";
import { platformOf } from "../channel";
import type { FormFacts } from "./facts";
import { isYesNo, pickCountry, pickOption, pickRange, pickYesNo, type YesNo } from "./options";
import { dateText, durationText, nameLocaleOf, PHRASES, salaryText, type FormLang } from "./phrases";
import { sensitiveFieldTopic, type FieldKind } from "./rules";
import type { FieldAnswer, FormField } from "./types";

/**
 * Resposta de um campo só com fatos do perfil, sem IA. Regras:
 *  - dado que não está no perfil nunca é inventado: fica para a pessoa;
 *  - aceites, documentos e assuntos sensíveis são sempre da pessoa, direto na página;
 *  - cálculo ou interpretação (anos de experiência, moeda, nível) pede conferência.
 * Devolve null quando a pergunta não é dessas (segue para o banco de respostas e a IA).
 */

export interface ResolveContext {
  lang: FormLang;
  /** Países em que a vaga fica ou aceita gente. */
  jobCountries: string[];
  jobRemote: boolean;
  company: string | null;
  source: string;
  jobUrl: string;
  today: Date;
  /** Tipos que o formulário pede, para não repetir o mesmo link em dois campos. */
  asked?: ReadonlySet<FieldKind>;
}

const ready = (values: string[], note: string | null = null): FieldAnswer => ({ status: "READY", values, origin: "PROFILE", note });
const review = (values: string[], note: string): FieldAnswer => ({ status: "REVIEW", values, origin: "PROFILE", note });
const person = (note: string): FieldAnswer => ({ status: "PERSON", values: [], origin: null, note });
/** Só a pessoa, direto no formulário: aceites, documentos e anexos não passam pelo Farol. */
const onPage = (note: string): FieldAnswer => ({ status: "PAGE", values: [], origin: null, note });

export const CONSENT_NOTE = "Leia e decida: o Farol nunca marca aceites nem termos por você.";
export const sensitiveAnswer = (topic: string): FieldAnswer => ({
  status: "SENSITIVE",
  values: [],
  origin: null,
  note: `Trata de ${topic}: o Farol não preenche nem guarda. Responda você, se quiser.`,
});

/** Põe um texto no campo: escolhe a opção equivalente quando há opções. */
function fill(field: FormField, value: string | null, alternatives: (string | null | undefined)[] = []): string[] | null {
  if (!value) return null;
  if (!field.options.length) return [value];
  const option = pickOption(field.options, [value, ...alternatives]);
  return option ? [option] : null;
}

/** Sim ou não no formato do campo. Nulo quando as opções não são de sim ou não. */
function yesNo(field: FormField, answer: YesNo, lang: FormLang): string[] | null {
  if (field.options.length) {
    const option = pickYesNo(field.options, answer);
    return option ? [option] : null;
  }
  return field.type === "CHECKBOX" ? null : [PHRASES[lang][answer]];
}

const missing = (field: FormField, what: string, where: string): FieldAnswer | null =>
  field.required ? person(`${what} não está no perfil. Preencha em ${where} ou responda aqui.`) : { status: "PERSON", values: [], origin: null, note: `Opcional: ${what.toLowerCase()} não está no perfil.` };

// ───── Direito de trabalho ─────

interface RightAnswer {
  right: "full" | "conditional" | "none" | null;
  countries: string[];
  explanation: string | null;
}

/** Direito de trabalho no país citado na pergunta ou, sem um, no país da vaga. */
function rightFor(question: string, facts: FormFacts, ctx: ResolveContext): RightAnswer {
  const cited = parseLocation(question);
  // Siglas só em maiúsculas: "us" em inglês é "nós" e "eu" em português é a própria pessoa.
  const euCited = cited.regions.includes("EU") || /\b(EU|UE)\b/.test(question) || /\b(european union|uniao europeia|union europea|unione europea|union europeenne|europaische union)\b/.test(normalizeText(question));
  const countries = cited.countryCodes.length ? cited.countryCodes : euCited ? [...EU_MEMBERS] : ctx.jobCountries;
  // Sem cidadania nem autorização no perfil, não há base para dizer que sim nem que não.
  if (!facts.nationalities.length && !facts.workRights.rights.length) return { right: null, countries, explanation: "As nacionalidades não estão no perfil. Cadastre em Perfil › Nacionalidades ou responda aqui." };
  if (!countries.length) return { right: null, countries: [], explanation: null };
  const rights = countries.map((c) => workRightIn(facts.workRights, c));
  const single = countries.length === 1 ? rights[0] : undefined;
  if (rights.every((r) => r?.status === "FULL")) return { right: "full", countries, explanation: single?.explanation ?? (euCited ? "Cidadania da UE: direito de trabalhar em todos os países do bloco." : null) };
  if (rights.every((r) => !r)) {
    // Quem já mora no país costuma ter alguma autorização: dizer "não" por ela seria um erro caro.
    if (facts.country && countries.includes(facts.country)) return { right: "conditional", countries, explanation: "O perfil não informa a sua autorização de trabalho no país em que você mora (Perfil › Nacionalidades)." };
    return { right: "none", countries, explanation: null };
  }
  return { right: "conditional", countries, explanation: (rights.find((r): r is WorkRight => r?.status === "CONDITIONAL") ?? single)?.explanation ?? null };
}

const countryList = (codes: string[]) => (codes.length > 3 ? "países da vaga" : codes.map((c) => countryName(c)).join(", "));

const AUTHORIZATION = /\b(authori[sz]ed to|legally (authori[sz]ed|entitled|eligible|permitted)|right to work|eligible to work|autorizad\w+|direito de trabalhar)\b/;
const WITHOUT = /\b(without|sem|sin|senza|sans|ohne)\b/;

// ───── Idiomas ─────

const LEVEL_RANK: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, NATIVE: 7 };
/** Palavras de cada nível, da mais precisa para a mais genérica. Nunca sobem o nível do perfil. */
const LEVEL_WORDS: Record<string, string[]> = {
  A1: ["a1", "beginner", "basic", "elementary", "iniciante", "basico", "principiante", "base", "debutant", "notions", "grundkenntnisse", "anfanger", "limited"],
  A2: ["a2", "basic", "elementary", "beginner", "basico", "base", "elementaire", "grundkenntnisse", "limited"],
  B1: ["b1", "intermediate", "intermediario", "intermedio", "medio", "conversational", "intermediaire", "mittelstufe", "limited working"],
  B2: ["b2", "upper intermediate", "intermediario avancado", "intermediate", "intermediario", "intermedio", "conversational", "intermediaire", "gut", "professional working"],
  C1: ["c1", "advanced", "avancado", "avanzado", "avanzato", "avance", "fortgeschritten", "professional working", "full professional", "fluent", "fluente", "fluido", "courant", "fliessend", "verhandlungssicher", "proficient"],
  C2: ["c2", "fluent", "fluente", "fluido", "proficient", "proficiente", "courant", "fliessend", "full professional", "advanced", "avancado", "avanzado"],
  NATIVE: ["native", "nativo", "native or bilingual", "bilingual", "bilingue", "lingua materna", "madrelingua", "lengua materna", "langue maternelle", "muttersprache", "fluent", "fluente"],
};

function languageAnswer(field: FormField, key: string, facts: FormFacts, lang: FormLang): FieldAnswer | null {
  const cited = mentionedLanguages(field.label);
  if (cited.length !== 1) return null;
  const code = cited[0]!;
  const known = facts.languages.find((l) => l.code === code);
  const name = languageName(code);
  const yesOrNo = field.type === "YES_NO" || isYesNo(field.options) || (!field.options.length && /^(are you|do you|can you|voce|voces|tem|possui|fala|hablas|parli|sprechen|parlez)\b/.test(key));
  if (!known) {
    const none = field.options.length ? pickOption(field.options, ["none", "no knowledge", "nenhum", "nenhuma", "nao falo", "no", "keine", "nessuno", "aucun"]) : null;
    if (yesOrNo) {
      const no = yesNo(field, "no", lang);
      return no ? review(no, `${name} não está entre os idiomas do perfil.`) : person(`${name} não está entre os idiomas do perfil.`);
    }
    return none ? review([none], `${name} não está entre os idiomas do perfil.`) : person(`${name} não está entre os idiomas do perfil. Cadastre em Perfil › Idiomas ou responda aqui.`);
  }
  const rank = LEVEL_RANK[known.level] ?? 0;
  if (yesOrNo) {
    const need = /\b(native|nativ\w|bilingu\w+|madrelingua)\b/.test(key)
      ? { yes: 7, no: 6 }
      : /\b(fluen\w+|proficien\w+|advanced|avancad\w|avanzad\w|dominio|professional)\b/.test(key)
        ? { yes: 5, no: 3 }
        : /\b(basic|basico|elementary)\b/.test(key)
          ? { yes: 1, no: 0 }
          : { yes: 4, no: 2 };
    const answer = rank >= need.yes ? "yes" : rank <= need.no ? "no" : null;
    const values = answer ? yesNo(field, answer, lang) : null;
    const level = known.level === "NATIVE" ? "nativo" : known.level;
    return values ? (answer === "yes" ? ready(values, `Nível no perfil: ${level}.`) : review(values, `Nível no perfil: ${level}.`)) : person(`Seu nível de ${name.toLowerCase()} no perfil é ${level}: decida se atende ao que a pergunta pede.`);
  }
  if (field.options.length) {
    const option = pickOption(field.options, LEVEL_WORDS[known.level] ?? []);
    return option ? review([option], `Nível no perfil: ${known.level === "NATIVE" ? "nativo" : known.level}. Confira a opção escolhida.`) : null;
  }
  const label = known.level === "NATIVE" ? PHRASES[lang].native : known.level;
  return ready([label]);
}

// ───── Tempo de experiência ─────

/** Palavras que não mudam o sentido de "quantos anos de experiência profissional você tem?". */
const GENERIC_YEARS = new Set(
  "how many much years year yrs of professional professionally work working total overall full time paid experience do does you have got in the a job market what is are your number quantos quanto tempo anos ano de da do experiencia profissional voce tem possui no na mercado trabalho total tempo atuacao cuantos anos experiencia laboral tienes tiene quanti anni di esperienza lavorativa hai combien d annees experience professionnelle avez vous as tu wie viele jahre berufserfahrung haben sie hast du".split(" "),
);

function experienceAnswer(field: FormField, key: string, facts: FormFacts, ctx: ResolveContext): FieldAnswer | null {
  // Tecnologias das experiências citadas na pergunta; a mais específica vence ("react native" sobre "react").
  const names = [...new Set(facts.experiences.flatMap((e) => e.technologies))].map((t) => ({ tech: t, norm: normalizeText(t) })).filter((t) => t.norm.length > 0);
  const hits = names.filter((t) => containsPhrase(key, t.norm)).sort((a, b) => b.norm.length - a.norm.length);
  const distinct = hits.filter((h, i) => !hits.slice(0, i).some((longer) => containsPhrase(longer.norm, h.norm)));
  let months: number;
  let about: string;
  if (distinct.length === 1) {
    const { tech, norm } = distinct[0]!;
    months = professionalMonths(facts.experiences.filter((e) => e.technologies.some((t) => normalizeText(t) === norm)), ctx.today);
    about = `com ${tech}`;
    if (!months) return null;
  } else if (!distinct.length && key.split(" ").every((w) => GENERIC_YEARS.has(w))) {
    months = professionalMonths(facts.experiences, ctx.today);
    about = "profissional";
    if (!months) return null;
  } else return null;

  const note = `Calculado pelas datas das experiências do perfil: ${durationLabel(months)} de experiência ${about}. Confira.`;
  if (field.options.length) {
    const option = pickRange(field.options, months / 12);
    return option ? review([option], note) : null;
  }
  if (field.type === "NUMBER") return review([String(Math.floor(months / 12))], note);
  if (field.type === "TEXT" || field.type === "LONG_TEXT") return review([durationText(months, ctx.lang)], note);
  return null;
}

// ───── Como soube da vaga ─────

const COMPANY_PAGE = [
  "company website", "company careers page", "careers page", "company career site", "company career page", "careers website", "career site", "career page", "corporate website", "website",
  "site da empresa", "pagina de carreiras", "site de carreiras", "pagina de vagas", "site institucional", "pagina web", "sito web", "sito aziendale", "site web", "unternehmenswebsite", "karriereseite",
  "job posting", "online search", "internet search", "internet", "online",
];
const JOB_BOARD = ["job board", "online job board", "job site", "job boards", "job portal", "site de vagas", "portal de vagas", "sites de vagas", "portal de empleo", "bolsa de trabajo", "jobborse", "stellenborse", "site d emploi", "internet", "online", "online search"];
const OTHER = ["other", "other please specify", "outro", "outros", "outra", "otro", "otra", "altro", "autre", "sonstiges", "andere"];
const BOARD_NAMES: Record<string, string> = {
  remotive: "Remotive",
  arbeitnow: "Arbeitnow",
  himalayas: "Himalayas",
  remoteok: "Remote OK",
  jobicy: "Jobicy",
  github: "GitHub",
  iel: "IEL",
  un: "UN Careers",
  jobtech: "Arbetsförmedlingen",
  adzuna: "Adzuna",
  jooble: "Jooble",
};

function heardAnswer(field: FormField, ctx: ResolveContext): FieldAnswer | null {
  const platform = platformOf(ctx.jobUrl);
  // Portais de vagas têm nome próprio; Greenhouse, Lever, Workable e afins são a página de carreiras da empresa.
  const board = BOARD_NAMES[ctx.source] ?? (platform.channel === "PORTAL" && platform.key !== "workday" ? platform.label : null);
  if (!field.options.length) return ready([board ?? PHRASES[ctx.lang].careersPage]);
  const option = pickOption(field.options, [...(board ? [board, ...JOB_BOARD] : COMPANY_PAGE), ...OTHER]);
  return option ? ready([option], `Vaga encontrada em: ${board ?? "página de carreiras da empresa"}.`) : null;
}

// ───── Todos os campos ─────

export function resolveField(field: FormField, kind: FieldKind | null, key: string, facts: FormFacts, ctx: ResolveContext): FieldAnswer | null {
  // Aceite é aceite, mesmo dentro de um bloco de perguntas sensíveis.
  if (kind === "consent") return onPage(CONSENT_NOTE);
  const topic = sensitiveFieldTopic(field);
  if (topic) return sensitiveAnswer(topic);
  if (kind === null) return null;
  const { lang } = ctx;
  const locale = nameLocaleOf(lang);
  const contact = "Perfil › Dados";

  // Menores: só o necessário para a empresa responder; o resto fica com a pessoa e o responsável.
  if (facts.isMinor && !field.required && (kind === "address" || kind === "birthDate" || kind === "age" || kind === "nationality" || kind === "postalCode"))
    return person("Opcional: o Farol não envia dados desnecessários de menores de idade.");
  // Declarações para marcar ("Tenho 18 anos ou mais") são da pessoa.
  if (field.type === "CHECKBOX" && !field.options.length) return onPage("Marque você, se for o caso: o Farol não faz declarações por você.");

  const text = (value: string | null, what: string, where = contact, alternatives: (string | null | undefined)[] = []): FieldAnswer | null => {
    const values = fill(field, value, alternatives);
    return values ? ready(values) : value ? null : missing(field, what, where);
  };

  switch (kind) {
    case "fullName":
      return text(facts.fullName, "O nome");
    case "firstName":
      return text(facts.firstName, "O nome");
    case "lastName":
      return text(facts.lastName, "O sobrenome");
    case "preferredName":
      return facts.preferredName ? ready([facts.preferredName]) : { status: "PERSON", values: [], origin: null, note: "Opcional: como você prefere ser chamado." };
    case "email":
      return text(facts.email, "O e-mail de contato");
    case "phone":
      return text(facts.phone?.e164 ?? facts.phone?.raw ?? null, "O telefone");
    case "phoneCountry": {
      if (!facts.phone?.country || !facts.phone.dial) return missing(field, "O código do país do telefone", contact);
      if (!field.options.length) return ready([`+${facts.phone.dial}`]);
      const option = pickCountry(field.options.map((o) => o.replace(/[+()\d]/g, " ").trim()), facts.phone.country);
      const index = option === null ? field.options.findIndex((o) => o.replace(/\D/g, "") === facts.phone!.dial) : field.options.findIndex((o) => o.replace(/[+()\d]/g, " ").trim() === option);
      return index >= 0 ? ready([field.options[index]!]) : null;
    }
    case "linkedin":
      return text(facts.linkedin, "O endereço do LinkedIn");
    case "github":
      return text(facts.github, "O endereço do GitHub");
    case "portfolio":
      return text(facts.portfolio ?? (ctx.asked?.has("website") ? null : facts.website), "O endereço do portfólio");
    case "website":
      // Sem site próprio, serve outro link, desde que o formulário não o peça em campo separado.
      return text(facts.website ?? (ctx.asked?.has("portfolio") ? null : facts.portfolio) ?? (ctx.asked?.has("github") ? null : facts.github), "O endereço do site");
    case "address":
      return text(facts.address, "O endereço");
    case "postalCode":
      return onPage("O Farol não guarda o CEP: digite no formulário.");
    case "city":
      return text(facts.city, "A cidade");
    case "state":
      return text(facts.state, "O estado", contact, [findBrazilState(facts.state)?.name, findBrazilState(facts.state)?.code]);
    case "country": {
      if (!facts.country) return missing(field, "O país de residência", contact);
      if (!field.options.length) return ready([countryName(facts.country, locale)]);
      const option = pickCountry(field.options, facts.country);
      return option ? ready([option]) : null;
    }
    case "location": {
      const place = [facts.city, facts.state, facts.country ? countryName(facts.country, locale) : null].filter(Boolean).join(", ");
      if (field.options.length && facts.country) {
        const option = pickOption(field.options, [facts.city, facts.state]) ?? pickCountry(field.options, facts.country);
        return option ? review([option], `Onde você mora, pelo perfil: ${place}.`) : null;
      }
      return text(place || null, "A cidade");
    }
    case "document":
      return onPage("O Farol não guarda documentos de identificação: digite direto no formulário.");
    case "currentCompany":
      return text(facts.currentCompany, "A empresa atual ou a última", "Perfil › Experiências");
    case "currentTitle":
      return text(facts.currentTitle, "O cargo atual ou o último", "Perfil › Experiências");

    case "birthDate":
      if (!facts.birthDate) return missing(field, "A data de nascimento", contact);
      if (!field.required) return person("Opcional: deixe em branco se preferir.");
      return review([field.type === "DATE" ? toDateInput(facts.birthDate) : dateText(facts.birthDate, lang)], "Confira o formato de data que o formulário pede.");
    case "age":
      if (facts.age === null) return missing(field, "A data de nascimento", contact);
      if (field.options.length) {
        const option = pickRange(field.options, facts.age);
        return option ? review([option], "Calculada pela data de nascimento.") : null;
      }
      return review([String(facts.age)], "Calculada pela data de nascimento.");
    case "adult": {
      if (facts.age === null) return missing(field, "A data de nascimento", contact);
      const values = yesNo(field, facts.age >= 18 ? "yes" : "no", lang);
      return values ? (facts.age >= 18 ? ready(values) : review(values, "Pela data de nascimento do perfil, ainda não completou 18 anos.")) : null;
    }
    case "nationality": {
      if (!facts.nationalities.length) return missing(field, "A nacionalidade", "Perfil › Nacionalidades");
      if (field.options.length) {
        const wanted = field.type === "MULTI_SELECT" ? facts.nationalities : facts.nationalities.slice(0, 1);
        const options = wanted.map((c) => pickCountry(field.options, c)).filter((o): o is string => o !== null);
        return options.length ? review(options, "Pelas nacionalidades do perfil. Confira.") : null;
      }
      if (/^(are|is|do|voce|e|es)\b/.test(key)) return null;
      return review([facts.nationalities.map((c) => countryName(c, locale)).join(", ")], "Pelas nacionalidades do perfil. Confira.");
    }

    case "workAuthorization":
    case "sponsorship": {
      const authorization = AUTHORIZATION.test(key);
      const without = WITHOUT.test(key);
      // "Pode trabalhar sem patrocínio?" pergunta pelo direito; "Precisa de patrocínio?", pela falta dele.
      const asksRight = kind === "workAuthorization" || without;
      if (kind === "sponsorship" && authorization && !without) return null;
      const answer = rightFor(field.label, facts, ctx);
      if (answer.right === null) return person(answer.explanation ?? "O país da vaga não está claro: responda conforme a sua situação.");
      if (answer.right === "conditional")
        return person(`${answer.explanation ?? `A sua autorização de trabalho (${countryList(answer.countries)}) depende de condições.`} Responda conforme a sua situação.`);
      const yes = asksRight ? answer.right === "full" : answer.right === "none";
      const values = field.type === "MULTI_SELECT" ? null : yesNo(field, yes ? "yes" : "no", lang);
      if (!values) return null;
      if (answer.right === "full") return ready(values, answer.explanation ?? `Direito de trabalho pelas cidadanias e autorizações do perfil: ${countryList(answer.countries)}.`);
      return review(values, `Pelo perfil, não há autorização de trabalho para: ${countryList(answer.countries)}. Confira.`);
    }

    case "relocation": {
      const jobElsewhere = ctx.jobCountries.length > 0 && facts.country !== null && !ctx.jobCountries.includes(facts.country);
      if (facts.openToRelocation) {
        const listed = !jobElsewhere || !facts.relocationCountries.length || ctx.jobCountries.some((c) => facts.relocationCountries.includes(c));
        const values = listed ? yesNo(field, "yes", lang) : null;
        return values ? ready(values, "Pelas preferências do perfil.") : person("O país da vaga não está entre os que você aceitaria (Perfil › Preferências). Decida você.");
      }
      const values = yesNo(field, "no", lang);
      return values ? review(values, "As preferências do perfil dizem que você não pretende se mudar. Confira.") : null;
    }

    case "startDate": {
      if (!facts.availableFrom) return missing(field, "A disponibilidade de início", "Perfil › Preferências");
      const now = facts.availableFrom <= ctx.today;
      if (field.type === "DATE") return review([toDateInput(now ? ctx.today : facts.availableFrom)], "Pela disponibilidade do perfil. Confira.");
      if (field.options.length) {
        const option = now ? pickOption(field.options, [PHRASES[lang].immediately, "immediately", "immediate", "asap", "as soon as possible", "imediato", "imediatamente", "inmediato", "subito", "sofort"]) : null;
        return option ? review([option], "Pela disponibilidade do perfil. Confira.") : null;
      }
      if (field.type === "YES_NO") return now ? ready(yesNo(field, "yes", lang)!) : null;
      return ready([now ? PHRASES[lang].immediately : dateText(facts.availableFrom, lang)], "Pela disponibilidade do perfil.");
    }

    case "salary": {
      if (!facts.salary) return missing(field, "A pretensão salarial", "Perfil › Preferências");
      if (field.options.length || field.type === "YES_NO") return null;
      const asks = /\b(annual|annually|yearly|per year|anual|annuo|annuel|jahres\w*|ral|year)\b/.test(key) ? "YEAR" : /\b(monthly|per month|mensal|mensual|mensile|mensuel|monat\w*|month)\b/.test(key) ? "MONTH" : /\b(hourly|per hour|hora|horaire|stunden\w*)\b/.test(key) ? "HOUR" : null;
      if (asks && asks !== facts.salary.period) return person(`A pergunta pede o valor ${PHRASES.pt.per[asks]} e a pretensão do perfil está ${PHRASES.pt.per[facts.salary.period]}: calcule e responda.`);
      const note = `Pretensão do perfil: ${salaryText(facts.salary, "pt")}. Confira a moeda e o período que a vaga usa.`;
      if (field.type === "NUMBER") return review([String(facts.salary.min ?? facts.salary.max)], note);
      return review([salaryText(facts.salary, lang)], note);
    }

    case "howHeard":
      return heardAnswer(field, ctx);
    case "experienceYears":
      return experienceAnswer(field, key, facts, ctx);
    case "languageLevel":
      return languageAnswer(field, key, facts, lang);
    case "workedHere": {
      if (!ctx.company) return null;
      const target = companyKey(ctx.company);
      const worked = facts.experiences.some((e) => companyKey(e.organization) === target);
      const values = yesNo(field, worked ? "yes" : "no", lang);
      return values ? review(values, worked ? `${ctx.company} aparece nas experiências do perfil.` : `${ctx.company} não aparece nas experiências do perfil. Confira.`) : null;
    }

    case "resume":
    case "coverLetter":
      return null;
    case "otherFile":
      return onPage("Anexe você o arquivo que este campo pede.");
  }
}
