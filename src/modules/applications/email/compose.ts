import type { FormLang } from "../form/phrases";
import type { EmailDraft } from "../service";

/**
 * E-mail de candidatura. O texto é a carta da vaga, quando existe; sem carta, um texto curto que só
 * diz o que é verdade: quem escreve, para qual vaga e que o currículo está anexado.
 */

interface Template {
  subject: (title: string) => string;
  greeting: string;
  body: (title: string, company: string | null) => string;
  closing: string;
}

const TEMPLATES: Record<FormLang, Template> = {
  pt: {
    subject: (t) => `Candidatura: ${t}`,
    greeting: "Olá,",
    body: (t, c) => `Gostaria de me candidatar à vaga de ${t}${c ? ` na ${c}` : ""}. Meu currículo segue em anexo. Fico à disposição para conversar.`,
    closing: "Atenciosamente,",
  },
  en: {
    subject: (t) => `Application: ${t}`,
    greeting: "Hello,",
    body: (t, c) => `I would like to apply for the ${t} position${c ? ` at ${c}` : ""}. Please find my resume attached. I would be glad to talk about it.`,
    closing: "Best regards,",
  },
  es: {
    subject: (t) => `Candidatura: ${t}`,
    greeting: "Hola:",
    body: (t, c) => `Me gustaría postularme al puesto de ${t}${c ? ` en ${c}` : ""}. Adjunto mi currículum. Quedo a su disposición para conversar.`,
    closing: "Saludos cordiales,",
  },
  it: {
    subject: (t) => `Candidatura: ${t}`,
    greeting: "Buongiorno,",
    body: (t, c) => `vorrei candidarmi alla posizione di ${t}${c ? ` presso ${c}` : ""}. In allegato trovate il mio curriculum. Resto a disposizione per un colloquio.`,
    closing: "Cordiali saluti,",
  },
  fr: {
    subject: (t) => `Candidature : ${t}`,
    greeting: "Bonjour,",
    body: (t, c) => `Je souhaite postuler au poste de ${t}${c ? ` chez ${c}` : ""}. Vous trouverez mon CV en pièce jointe. Je reste à votre disposition pour un échange.`,
    closing: "Cordialement,",
  },
  de: {
    subject: (t) => `Bewerbung: ${t}`,
    greeting: "Guten Tag,",
    body: (t, c) => `hiermit bewerbe ich mich auf die Stelle ${t}${c ? ` bei ${c}` : ""}. Meinen Lebenslauf finden Sie im Anhang. Für ein Gespräch stehe ich gern zur Verfügung.`,
    closing: "Mit freundlichen Grüßen",
  },
};

export const SUBJECT_MAX = 200;
export const BODY_MAX = 8_000;

/** Uma linha só: quebras de linha num assunto viram cabeçalhos de e-mail. */
export const cleanSubject = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, SUBJECT_MAX);

const EMAIL = /^[^\s@<>(),;:"\\[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
export const isEmailAddress = (s: string) => s.length <= 200 && EMAIL.test(s);

/** O texto como é guardado e enviado. */
export const cleanDraft = (d: Pick<EmailDraft, "to" | "subject" | "body">) => ({
  to: d.to.trim().toLowerCase(),
  subject: cleanSubject(d.subject),
  body: d.body.replace(/\r\n/g, "\n").trim().slice(0, BODY_MAX),
});

export function composeEmail(input: {
  lang: FormLang;
  to: string;
  title: string;
  company: string | null;
  name: string;
  /** Assunto que o anúncio pede, quando pede. */
  requestedSubject: string | null;
  letter: string | null;
}): EmailDraft {
  const t = TEMPLATES[input.lang];
  const base = input.requestedSubject ?? t.subject(input.title);
  // Anúncios costumam pedir "Assunto: Vaga X - Seu nome": o nome entra no fim, sem repetir.
  const filled = base.replace(/\b(seu nome( completo)?|nome completo|your (full )?name|nome e sobrenome)\b/gi, input.name);
  const subject = filled.toLowerCase().includes(input.name.toLowerCase()) ? filled : `${filled} — ${input.name}`;
  const letter = input.letter?.trim();
  const body = letter || [t.greeting, t.body(input.title, input.company), `${t.closing}\n${input.name}`].join("\n\n");
  return { to: input.to, subject: cleanSubject(subject), body: body.slice(0, BODY_MAX) };
}

/** Janela "Escrever" do Gmail já preenchida: a pessoa anexa o currículo e envia. */
export function gmailComposeUrl(draft: Pick<EmailDraft, "to" | "subject" | "body">): string {
  const params = new URLSearchParams({ view: "cm", fs: "1", to: draft.to, su: draft.subject, body: draft.body.slice(0, 5_000) });
  return `https://mail.google.com/mail/?${params.toString()}`;
}
