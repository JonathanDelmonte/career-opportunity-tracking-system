import { companyKey } from "@/modules/sources/normalize";
import { normalizeText } from "@/modules/sources/text";
import { sensitiveTopic } from "@/modules/ai/sensitive";
import type { FormField } from "./types";

/**
 * Reconhecimento dos campos mais comuns em formulários de candidatura, em português, inglês, espanhol,
 * italiano, francês e alemão. O que não for reconhecido aqui segue para o banco de respostas e, se a
 * pessoa quiser, para a IA.
 */

export type FieldKind =
  | "fullName" | "firstName" | "lastName" | "preferredName" | "email" | "phone" | "phoneCountry"
  | "linkedin" | "github" | "portfolio" | "website"
  | "address" | "postalCode" | "city" | "state" | "country" | "location"
  | "resume" | "coverLetter" | "otherFile"
  | "currentCompany" | "currentTitle"
  | "salary" | "startDate" | "relocation" | "workAuthorization" | "sponsorship"
  | "adult" | "age" | "birthDate" | "nationality" | "document"
  | "howHeard" | "experienceYears" | "languageLevel" | "workedHere"
  | "consent";

/** Texto da pergunta para comparar: sem acento, sem marcas de obrigatório e sem numeração. */
export function questionKey(question: string): string {
  const clean = question
    .replace(/\((?:required|optional|obrigat[óo]ri[oa]|opcional|requerido|facultatif|pflichtfeld)\)/gi, " ")
    .replace(/[*✱＊]+/g, " ")
    .replace(/^\s*\d{1,2}\s*[.)-]\s+/, "");
  return normalizeText(clean).slice(0, 300);
}

const wordCount = (s: string) => (s ? s.split(" ").length : 0);

interface Rule {
  kind: FieldKind;
  /** Aplicada ao texto normalizado da pergunta. */
  label: RegExp;
  /** Só vale para rótulos curtos: em perguntas longas, a palavra costuma ser outra coisa. */
  maxWords?: number;
  not?: RegExp;
}

const THIRD_PARTY = /\b(emergency|emergencia|reference|referencia|referral|referred|indicou|indicacao|manager|gestor|supervisor|recruiter|responsavel|guardian|mother|father|mae|pai|friend|employee|funcionario)\b/;

/** "Possui CNH?" pergunta se a pessoa tem o documento, não o número dele. */
const OWNS_DOCUMENT = /^(?!.*\b(numero|number|informe|digite|n do)\b).*\b(possui|tem|tens|do you (have|hold)|have you|valid|valida|categoria|category|tienes|hai)\b/;

const RULES: Rule[] = [
  { kind: "linkedin", label: /\blinked ?in\b/, maxWords: 14, not: /\b(hear|soube|conheceu|found|follow|segue)\b/ },
  { kind: "github", label: /\b(git ?hub|gitlab)\b/, maxWords: 10 },
  { kind: "portfolio", label: /\b(portfolio|portifolio|behance|dribbble)\b/, maxWords: 10 },
  { kind: "website", label: /\b(website|web site|personal site|site pessoal|pagina web|sito web|site web|webseite|homepage)\b/, maxWords: 6, not: /\b(hear|soube|company|empresa)\b/ },
  { kind: "email", label: /\b(e ?mail|correo electronico|adresse electronique)\b/, maxWords: 7, not: THIRD_PARTY },
  { kind: "phoneCountry", label: /^(phone )?(country|dial(ing)?|area) code$|^(ddi|codigo do pais)$/ },
  { kind: "phone", label: /\b(phone|telephone|mobile|cell ?phone|celular|telefone|whatsapp|telefono|movil|cellulare|telefon\w*|handy(nummer)?|numero de contato|contact number)\b/, maxWords: 7, not: THIRD_PARTY },
  { kind: "preferredName", label: /\b(preferred (first |full )?name|name you prefer|nickname|apelido|como (voce )?(prefere|gostaria de) ser chamad\w)\b/, maxWords: 10 },
  { kind: "firstName", label: /^((legal |your )?first( legal)? name|given name|primeiro nome|nome proprio|primer nombre|prenom|vorname|nome di battesimo)( s)?$/ },
  { kind: "lastName", label: /^((legal |your )?last( legal)? name|surname|family name|sobrenome|ultimo nome|apellidos?|cognome|nachname|familienname|nom de famille)( s)?$/ },
  { kind: "fullName", label: /^((your |candidate |applicant )?(full |legal |complete |full legal )?name|(seu )?nome( e sobrenome| completo| completo do candidato| do candidato)?|nombre( completo| y apellidos?)?|nome e cognome|nom( complet| et prenom)?|vollstandiger name|name vorname|vor und nachname)$/ },
  { kind: "coverLetter", label: /\b(cover letter|covering letter|motivation(al)? letter|letter of motivation|carta de (apresentacao|motivacao|presentacion)|lettera (di presentazione|motivazionale)|lettre de motivation|anschreiben|motivationsschreiben)\b/, maxWords: 12 },
  { kind: "resume", label: /\b(resume|cv|curriculo|curriculum( vitae)?|lebenslauf)\b/, maxWords: 10 },
  { kind: "postalCode", label: /\b(zip( code)?|postal code|post ?code|cep|codigo postal|code postal|postleitzahl|plz|cap)\b/, maxWords: 6 },
  { kind: "document", label: /\b(cpf|rg|cnh|pis|ctps|carteira de trabalho|social security|ssn|national id|passport number|numero do passaporte|tax id|nif|dni|codice fiscale|cnpj)\b/, maxWords: 10, not: OWNS_DOCUMENT },
  { kind: "birthDate", label: /\b(date of birth|birth ?date|birthday|data de nascimento|fecha de nacimiento|data di nascita|date de naissance|geburtsdatum)\b/, maxWords: 8 },
  { kind: "adult", label: /\b(at least|over|older than|minimum of|mais de|pelo menos|acima de|ter|tem|possui|have you turned|mindestens|al menos|mayor de|maggiore di)\b.*\b(18|eighteen|dezoito)\b|\b(18|eighteen|dezoito)( years| anos)?( of age)? (or older|or over|ou mais)\b|\bmaior(idade)? de idade\b|\blegal working age\b/, not: /\b(months?|mes|meses|mesi|mois|monate|hours?|horas?)\b/ },
  { kind: "age", label: /^((your |sua |what is your |qual (e )?(a )?sua )?(age|idade|edad|eta|alter)|how old are you|quantos anos voce tem)$/ },
  { kind: "nationality", label: /\b(nationality|nationalities|citizenships?|citizen of|nacionalidades?|cidadanias?|ciudadania|cittadinanza|nationalite|staatsangehorigkeit)\b/, maxWords: 14 },
  { kind: "sponsorship", label: /\b(sponsor(ship|ed|ing)?|patrocini\w+|(need|require|precis\w+|necessit\w+) (de |of )?(a |an |um )?(work )?(visa|visto)|visa support|visado|visum)\b/ },
  { kind: "workAuthorization", label: /\b(authori[sz]ed to (legally )?work|legally (authori[sz]ed|entitled|eligible|permitted|able) to work|eligib\w+ to work|right to work|work (authori[sz]ation|permit|eligibility)|permitted to work|(autorizacao|permissao|direito|permiso|autorizacion|derecho) (legal )?(de|para|a|al) (trabalh\w+|trabaj\w+)|autorizad\w+ (legalmente )?(a|para) (trabalh\w+|trabaj\w+)|permesso di lavoro|permis de travail|autorise a travailler|arbeitserlaubnis|arbeitsgenehmigung)\b/ },
  { kind: "relocation", label: /\b(relocat\w+|mudar(ia)? de (cidade|estado|pais)|mudanca de (cidade|estado|pais)|disponibilidade (para|de) mudanca|reubicacion|trasferir\w+|demenager|umzug|umziehen)\b/ },
  { kind: "salary", label: /\b(salar(y|ies)|compensation|pretensao|remuneracao|expected pay|desired pay|pay expectations?|expectativa salarial|pretensiones|expectativas? salarial(es)?|sueldo|retribuzione|ral|salaire|remuneration|gehalts\w+|hourly rate|valor (da )?hora)\b/, not: /\b(comfortable|range (posted|listed|above)|aligned|de acordo|ciente|aware|atende|compativel|within)\b/ },
  { kind: "startDate", label: /\b(start date|(can|could|able to|available to|earliest) (you )?(start|join)|available (from|to start)|when (can|could|would) you (be able to )?(start|join)|data de inicio|disponibilidade (para|de) inicio|inicio imediato|quando (voce )?(pode|poderia|podera) (comecar|iniciar)|a partir de quando|cuando (puedes|podrias) (empezar|comenzar|incorporarte)|disponibilita|date de debut|eintrittsdatum|eintrittstermin|fruhestmoglich\w*)\b/ },
  { kind: "howHeard", label: /\b(how did you (\w+ )?(hear|find|learn|come)|where did you (\w+ )?(hear|find|see|learn)|como (voce )?(ficou sabendo|soube|conheceu|encontrou|nos encontrou|descobriu)|onde (voce )?(encontrou|viu|soube|ficou sabendo)|por onde (voce )?(soube|conheceu)|como (nos )?(conociste|encontraste|te enteraste)|como supiste|come (ci )?hai (conosciuto|trovato|saputo)|comment avez vous (connu|entendu|decouvert)|wie (haben sie|hast du|bist du|sind sie)|application source|origem da candidatura)\b/ },
  { kind: "workedHere", label: /\b((worked|employed|currently work\w*) ((for|at|by|with) (us|our|this (company|organi[sz]ation|group|employer))|here)|(trabalhou|trabalha|foi (funcionari|colaborador|estagiari)\w*) (aqui|conosco|com a gente|para nos|(n?esta|n?essa|na|em nossa|na nossa) (empresa|companhia|organizacao)|(n?este|n?esse|no|em nosso|no nosso) grupo)|(former|ex) (employee|funcionari\w|colaborador\w?)|trabajado (aqui|con nosotros|en esta empresa)|lavorato (qui|con noi|per noi|in questa azienda)|travaille (ici|chez nous|pour nous)|(bei|fur) uns gearbeitet)\b/ },
  { kind: "languageLevel", label: /\b((level|proficien\w+|fluen\w+|fluent|nivel|dominio|conhecimento|speak|comfortable (speaking|communicating|working)|fale|fala|livello|niveau|command)\b.*\b(english|ingles|spanish|espanhol|espanol|portuguese|portugues|italian|italiano|french|frances|german|alemao|inglese|anglais|englisch\w*|deutsch\w*|allemand|dutch|holandes)|(english|ingles|spanish|espanhol|espanol|portuguese|portugues|italian|italiano|french|frances|german|alemao|inglese|anglais|englisch\w*|deutsch\w*|dutch|holandes)\b.*\b(level|proficien\w+|fluen\w+|fluent|nivel|skills?|kenntnisse|livello|niveau|avancado|intermediario|advanced|intermediate|native))\b/ },
  { kind: "experienceYears", label: /\b((how many|number of|total) (years|yrs)|years of( \w+){0,4} experience|(quantos|numero de) anos|anos de (experiencia|atuacao)|cuantos anos|anos de experiencia|quanti anni|anni di esperienza|combien d annees|annees d experience|wie viele jahre|jahre (berufs)?erfahrung|(how much|quanto tempo de) (\w+ ){0,3}(experience|experiencia))\b/ },
  { kind: "currentCompany", label: /\b((current|present|most recent|last|previous|current or (most )?(recent|previous|last)) (company|employer|organi[sz]ation)|(empresa|empregador) (atual|mais recente|anterior|atual ou (ultima|mais recente))|ultima empresa|empresa actual|azienda attuale|entreprise actuelle|aktueller arbeitgeber)\b|^(org|company|employer|empresa|company name)$/, maxWords: 9 },
  { kind: "currentTitle", label: /\b((current|present|most recent|last|current or (most )?(recent|previous|last)) ((job )?title|role|position|occupation)|(cargo|funcao|profissao) (atual|mais recente|atual ou ultim[oa])|ultimo cargo|cargo actual|puesto actual|ruolo attuale|poste actuel|aktuelle position)\b|^(job title|title|cargo|occupation|profissao)$/, maxWords: 9 },
  { kind: "address", label: /\b((street|home|mailing|full|residential) address|address( line)?( 1)?|endereco( completo| residencial)?|logradouro|direccion|indirizzo|adresse|anschrift)\b/, maxWords: 6, not: /\b(e ?mail|ip|line 2|complemento|web)\b/ },
  { kind: "location", label: /\b(location city|current location|your location|where (are you|do you) (currently )?(based|located|live|living|reside)|city and (state|country)|city state( and)?( country)?|cidade (e|uf|estado)( estado| uf| pais)?|onde (voce )?(mora|reside|esta localizad\w)|localizacao( atual)?|local de residencia|cidade (onde|em que) (voce )?(mora|reside)|donde (vives|resides)|ubicacion|dove (vivi|abiti)|lieu de residence|wohnort)\b|^location$/, not: /\b(country|pais) (do|are|em que|where|in which)\b|\bwhich country\b/ },
  { kind: "country", label: /\b((which|what) country|country (of residence|you (currently )?(live|reside)|where you|in which|you are)|pais (de residencia|onde|em que|que (voce )?(mora|reside))|em que pais|country of residence|pais de residencia|paese di residenza|pays de residence|wohnsitzland)\b|^(country|pais|paese|pays|land|current country)$/, maxWords: 16 },
  { kind: "state", label: /^(state|state province|province|estado|uf|estado uf|region|provincia|regiao|state or province|state region)$/ },
  { kind: "city", label: /^((current |your |home )?city( of residence| town)?|town|cidade( atual| de residencia| onde mora)?|municipio|ciudad|citta|ville|stadt|ort)$/ },
];

const CONSENT =
  /\b(i (have read|agree|consent|accept|acknowledge|certify|confirm|understand|authori[sz]e|declare)|agree to|consent to|do you (agree|consent|accept|acknowledge)|by (checking|clicking|submitting|selecting)|privacy (policy|notice|statement)|terms (and|of|&)|data (protection|privacy)|process(ing)? (of )?my (personal )?data|gdpr|lgpd|(li|aceito|concordo|autorizo|declaro|confirmo|estou ciente|ciente)( |$)|politica de privacidade|termos? de|aviso de privacidade|tratamento de (meus )?dados|banco de talentos|talent (pool|community)|acepto|autorizzo|acconsento|j accepte|ich (stimme|akzeptiere|willige)|datenschutz\w*|marketing (e ?mails?|communications?|messages?)|comunicacoes de marketing|newsletter|keep (my|me)|future (opportunities|openings))\b/;

/** Opção que é um aceite ou uma declaração ("Li e concordo", "I acknowledge"). */
const DECLARATION =
  /^((yes|sim|si|ja|oui) )?((i|eu|ich|j|yo) )?((have )?(read|li|he leido|ho letto)( and| e| y| und)? )?(agree|accept|acknowledge|consent|confirm|certify|understand|declare|concordo|aceito|autorizo|declaro|confirmo|estou (ciente|de acordo)|ciente|de acordo|acepto|accetto|acconsento|autorizzo|accepte|stimme|akzeptiere|willige)\b/;

/** Bloco do telefone: o "País" dentro dele é o código de discagem. */
const PHONE_SECTION = /^(phone|telephone|mobile|cell ?phone|telefone|celular|telefono|movil|cellulare|telefon|handy)( number| nummer)?$|^numero de (telefone|celular|telefono)$/;

const DEMOGRAPHIC_SECTION = /\b(demographic|demografic\w*|voluntary|self identif\w*|equal (employment )?opportunity|eeo|eeoc|diversity|diversidade|inclusao|inclusion|autodeclar\w*|veteran|disability|deficiencia)\b/;

/** Assuntos sensíveis próprios de formulários estrangeiros, além dos da LGPD. */
const EXTRA_SENSITIVE: [string, RegExp][] = [
  ["nome social", /\bnome social\b/],
  ["serviço militar", /\b(veteran|veterano|military (service|status)|armed forces|servico militar|reservista|forcas armadas)\b/],
  ["condição de refugiado", /\b(refugee|refugiad\w|asylum|asilo)\b/],
  ["origem social", /\b(first generation|socio ?economic|socioeconomic\w*|parental (education|occupation)|free school meals|classe social|renda familiar|escolaridade (dos|de seus) pais)\b/],
];

/** Assunto que o Farol nunca preenche nem manda para a IA. */
export function sensitiveFieldTopic(field: Pick<FormField, "label" | "options"> & { section?: string | null }): string | null {
  const direct = sensitiveTopic(field.label);
  if (direct) return direct;
  const norm = normalizeText(field.label);
  const extra = EXTRA_SENSITIVE.find(([, re]) => re.test(norm));
  if (extra) return extra[0];
  if (field.section && DEMOGRAPHIC_SECTION.test(normalizeText(field.section))) return "pesquisa de diversidade";
  // Rótulo neutro ("Please select"), mas as opções entregam o assunto.
  const options = field.options.slice(0, 12).join(" | ");
  return options && wordCount(norm) <= 6 ? sensitiveTopic(options) : null;
}

/** Atributos padronizados do HTML (autocomplete) e nomes usados pelos sistemas de vagas. */
const BY_AUTOCOMPLETE: Record<string, FieldKind> = {
  "given-name": "firstName",
  "family-name": "lastName",
  name: "fullName",
  email: "email",
  tel: "phone",
  "tel-national": "phone",
  "street-address": "address",
  "address-line1": "address",
  "address-level2": "city",
  "address-level1": "state",
  "postal-code": "postalCode",
  country: "country",
  "country-name": "country",
  bday: "birthDate",
  organization: "currentCompany",
  "organization-title": "currentTitle",
};

const BY_NAME: Record<string, FieldKind> = {
  first_name: "firstName",
  last_name: "lastName",
  preferred_name: "preferredName",
  email: "email",
  phone: "phone",
  resume: "resume",
  cover_letter: "coverLetter",
  org: "currentCompany",
  "candidate-location": "location",
  _systemfield_name: "fullName",
  _systemfield_email: "email",
  _systemfield_resume: "resume",
  _systemfield_phone: "phone",
  _systemfield_location: "location",
  "urls[linkedin]": "linkedin",
  "urls[github]": "github",
  "urls[portfolio]": "portfolio",
  "urls[other website]": "website",
  "urls[other]": "website",
};

/** Trabalho no passado: junto do nome da empresa da vaga, pergunta se a pessoa já trabalhou lá. */
const WORKED =
  /\b(worked|employed|(currently|previously) work\w*|trabalhou|(ja|atualmente) trabalha|trabalha (atualmente|hoje)|(foi|ex) (funcionari|colaborador|estagiari)\w*|trabajado|lavorato|travaille|gearbeitet)\b/;

function mentions(key: string, company: string | null | undefined): boolean {
  // "Loja Exemplo LTDA" aparece nas perguntas como "Loja Exemplo".
  return [normalizeText(company), companyKey(company)].some((name) => name.length >= 3 && ` ${key} `.includes(` ${name} `));
}

export interface FormContext {
  /** O formulário também pede o sobrenome à parte. */
  hasLastName?: boolean;
  /** Empresa da vaga: reconhece "Você já trabalhou na Empresa X?". */
  company?: string | null;
}

export interface Classified {
  kind: FieldKind | null;
  /** Texto normalizado da pergunta (chave do banco de respostas). */
  key: string;
}

/** Reconhece o campo. O contexto só refina o tipo; a chave depende apenas do texto da pergunta. */
export function classifyField(field: FormField, ctx: FormContext = {}): Classified {
  const key = questionKey(field.label);
  const words = wordCount(key);
  const name = field.name?.toLowerCase().trim() ?? "";
  if (field.type === "FILE") {
    const text = `${key} ${normalizeText(field.name)}`;
    if (/\b(cover|carta|motivation\w*|anschreiben|lettre)\b/.test(text)) return { kind: "coverLetter", key };
    if (/\b(resume|cv|curriculo|curriculum|lebenslauf|systemfield resume)\b/.test(text)) return { kind: "resume", key };
    return { kind: "otherFile", key };
  }
  if (BY_NAME[name]) return { kind: BY_NAME[name]!, key };

  // Aceites nunca são marcados pelo Farol, em qualquer tipo de campo.
  if (field.type === "CHECKBOX" || field.type === "YES_NO" || field.type === "SELECT" || field.type === "MULTI_SELECT") {
    if (CONSENT.test(key) && (field.type === "CHECKBOX" || words > 4)) return { kind: "consent", key };
    if (field.type === "CHECKBOX" && field.options.length && CONSENT.test(normalizeText(field.options.join(" ")))) return { kind: "consent", key };
    // Uma opção só ("Confirmo") não é uma pergunta: é uma declaração.
    if (field.options.length === 1 || (field.options.length <= 5 && field.options.some((o) => DECLARATION.test(normalizeText(o))))) return { kind: "consent", key };
  }
  if (/^(country|pais|paese|pays|land)$/.test(key) && PHONE_SECTION.test(normalizeText(field.section))) return { kind: "phoneCountry", key };

  if (key === "nome" || key === "nombre" || key === "nom" || key === "name") return { kind: ctx.hasLastName ? "firstName" : "fullName", key };
  for (const rule of RULES) {
    if (rule.maxWords && words > rule.maxWords) continue;
    if (!rule.label.test(key) || rule.not?.test(key)) continue;
    return { kind: rule.kind, key };
  }
  if (WORKED.test(key) && mentions(key, ctx.company)) return { kind: "workedHere", key };
  const auto = field.autocomplete?.toLowerCase().trim().split(/\s+/).pop() ?? "";
  if (BY_AUTOCOMPLETE[auto] && (words <= 5 || !key)) return { kind: BY_AUTOCOMPLETE[auto]!, key };
  return { kind: null, key };
}

const IDENTITY = new Set<FieldKind>([
  "fullName", "firstName", "lastName", "preferredName", "email", "phone", "phoneCountry",
  "linkedin", "github", "portfolio", "website", "address", "postalCode", "city", "state", "country", "location",
  "resume", "coverLetter", "otherFile",
]);

/** Dados de contato e arquivos: preenchidos na hora, sem virar "pergunta" para revisar. */
export const isIdentity = (kind: FieldKind | null): boolean => kind !== null && IDENTITY.has(kind);
