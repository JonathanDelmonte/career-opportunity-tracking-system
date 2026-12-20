/** E-mail, telefone e endereços de site no texto de um currículo. */

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(?:\+\s?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/;
export const URL_RE =
  /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|dev|io|me|net|org|br|app|site|tech|xyz|page|eu|it|de|pt|es|fr|co|info|blog|online|portfolio|design|studio|art|work|cloud|us|uk|ca|ch|nl|ar|cl|mx|vercel\.app|github\.io)(?:\.[a-z]{2})?(?![a-z0-9-])(?:\/[^\s,;)]*)?/i;

export function findUrls(text: string): string[] {
  const withoutEmails = text.replace(new RegExp(EMAIL_RE.source, "g"), " ");
  const out: string[] = [];
  const re = new RegExp(URL_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutEmails))) out.push(m[0].replace(/[.,;:]+$/, ""));
  return out;
}

export function phoneIn(text: string): string | null {
  const m = text.match(PHONE_RE);
  if (!m) return null;
  const digits = m[0].replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  // Evita confundir períodos ("2019 - 2021") com telefone.
  if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) return null;
  return m[0].trim();
}

/** Traz e-mail, telefone ou endereço de site. */
export function isContact(text: string): boolean {
  return EMAIL_RE.test(text) || Boolean(phoneIn(text)) || findUrls(text).length > 0;
}
