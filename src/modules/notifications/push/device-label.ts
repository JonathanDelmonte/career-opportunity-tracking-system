/** Nome do aparelho na lista de quem recebe avisos, pelo que o próprio navegador diz ser. */

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(A|iOS)?\//, "Edge"],
  [/\b(OPR|OPT)\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS)\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, "no iPhone"],
  [/\biPad\b/, "no iPad"],
  [/\bAndroid\b/, "no Android"],
  [/\bCrOS\b/, "no Chromebook"],
  [/\bWindows\b/, "no Windows"],
  [/\bMac OS X\b/, "no Mac"],
  [/\bLinux\b/, "no Linux"],
];

const find = (list: [RegExp, string][], userAgent: string) => list.find(([pattern]) => pattern.test(userAgent))?.[1];

/** iPhone e iPad: lá os avisos só existem com o Farol na Tela de Início. O iPad se apresenta como Mac. */
export const isAppleMobile = (userAgent: string, touch: boolean) => /\b(iPhone|iPad|iPod)\b/.test(userAgent) || (touch && /\bMacintosh\b/.test(userAgent));

export function deviceLabel(userAgent: string, { touch = false, installed = false } = {}): string {
  const system = touch && /\bMacintosh\b/.test(userAgent) ? "no iPad" : find(SYSTEMS, userAgent);
  const browser = installed ? "Farol instalado" : (find(BROWSERS, userAgent) ?? "Navegador");
  return system ? `${browser} ${system}` : browser;
}
