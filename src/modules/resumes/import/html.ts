/** Converte o HTML gerado pelo mammoth (DOCX) em linhas de texto, preservando marcadores de lista. */

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", bull: "•" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const LINK_OPEN = "\u0001";
const LINK_CLOSE = "\u0002";

function comparable(u: string): string {
  return u
    .trim()
    .replace(/^mailto:/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[/#?]+$/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** `<a href="https://…">Repositório</a>` → `Repositório <https://…>` (só http, https e mailto; nada se o endereço já está no rótulo). */
function keepLinks(html: string): string {
  return html.replace(/<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const url = decodeEntities(href).trim();
    const label = decodeEntities(inner.replace(/<[^>]+>/g, ""));
    if (!/^(?:https?:\/\/|mailto:)[^\s<>"]{3,500}$/i.test(url)) return inner;
    const target = comparable(url);
    if (!target || comparable(label).includes(target) || (/^mailto:/i.test(url) && label.includes("@"))) return inner;
    return `${inner} ${LINK_OPEN}${url}${LINK_CLOSE}`;
  });
}

export function htmlToText(html: string): string {
  const text = keepLinks(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h[1-6]|li|tr|div|ul|ol|table|blockquote)>/gi, "\n")
    .replace(/<(td|th)[^>]*>/gi, "  ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replaceAll(LINK_OPEN, "<")
    .replaceAll(LINK_CLOSE, ">")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
