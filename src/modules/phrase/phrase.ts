import { normalizeText } from "@/modules/sources/text";

/**
 * Uma busca escrita em português, palavra por palavra. Quem a interpreta (eventos ou vagas) vai marcando o que
 * entendeu; o que sobra vira palavra-chave. São regras, sem IA: funciona sem chave e na hora.
 */

export const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const NUMBERS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, quinze: 15, vinte: 20, trinta: 30, sessenta: 60, noventa: 90 };
export const LANGUAGES: Record<string, string> = { ingles: "en", portugues: "pt", espanhol: "es", frances: "fr", italiano: "it", alemao: "de", holandes: "nl", sueco: "sv" };

export const OF_WORDS = new Set(["de", "do", "da", "dos", "das"]);
/** Palavras que só ligam a frase ou falam do próprio pedido ("quero achar..."). */
export const CONNECTIVES =
  ("a o as os um uma uns umas de da do das dos em no na nos nas ao aos para pra pro por pelo pela pelos pelas com sobre entre que qual quais onde quando como se me meu minha meus minhas eu nos mim " +
    "seja sejam ser sao esta estao estou vai vao ter tem tenha tenham haja havera ha houver existe existem " +
    "quero queria gostaria preciso procuro procurar procure procurando pesquisar pesquise pesquisa buscar busque busco busca encontrar encontre achar ache mostre mostrar mostra listar liste lista ver veja").split(" ");

export interface Word {
  raw: string;
  norm: string;
  /** Palavra já entendida: o que ela virou. */
  used: string | null;
}

const GAP = "¦";
/** Datas já lidas: "dt10x3x0", "mt3x2027", "yr2027". */
const DATE_WORD = /^(dt\d+x\d+x\d+|mt\d+x\d+|yr\d+)$/;

export class Phrase {
  words: Word[];

  constructor(raw: string) {
    const text = raw
      .slice(0, 300)
      .replace(/&/g, " e ")
      // Datas em números: 10/03, 10/03/2027, 2027-03-10
      .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => ` dt${Number(d)}x${Number(m)}x${y} `)
      .replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/g, (_, d, m, y) => ` dt${Number(d)}x${Number(m)}x${y ? (y.length === 2 ? `20${y}` : y) : 0} `)
      .replace(/\b(\d{1,2})\s?[-–]\s?(\d{1,2})(?=\s+de\s)/g, "$1 a $2");
    this.words = [...text.matchAll(/(?:(?<![\p{L}\p{N}])\.(?=NET\b))?[\p{L}\p{N}][\p{L}\p{N}+#]*(?:[-'’.][\p{L}\p{N}+#]+)*|[,;()/|]/giu)].map(([w]) => (/^[,;()/|]$/.test(w) ? { raw: ",", norm: ",", used: null } : { raw: w, norm: normalizeText(w), used: null }));
    this.joinDates();
  }

  /** "10 de março de 2027" e "março" viram uma palavra só, com o dia e o mês já lidos. */
  private joinDates(): void {
    const out: Word[] = [];
    const year = (i: number): [number, number] => {
      const at = (j: number) => (/^20\d{2}$/.test(this.words[j]?.norm ?? "") ? Number(this.words[j]!.norm) : 0);
      const skip = /^(de|do|em|,)$/.test(this.words[i]?.norm ?? "") ? 1 : 0;
      return at(i + skip) ? [at(i + skip), skip + 1] : [0, 0];
    };
    const push = (from: number, count: number, norm: string) => out.push({ raw: this.words.slice(from, from + count).map((w) => w.raw).join(" "), norm, used: null });
    for (let i = 0; i < this.words.length; ) {
      const [w, next, after] = [this.words[i]!.norm, this.words[i + 1]?.norm, this.words[i + 2]?.norm];
      const day = /^(\d{1,2})[oº]?$/.exec(w)?.[1] ?? (w === "primeiro" ? "1" : null);
      const monthOf = (name: string | undefined) => (name ? Math.max(MONTHS.indexOf(name), MONTHS_SHORT.indexOf(name)) + 1 : 0);
      if (day && Number(day) >= 1 && Number(day) <= 31 && next === "de" && monthOf(after)) {
        const [y, used] = year(i + 3);
        push(i, 3 + used, `dt${Number(day)}x${monthOf(after)}x${y}`);
        i += 3 + used;
      } else if (MONTHS.includes(w) && !(this.words[i - 1]?.norm === "de" && this.words[i - 2]?.norm === "rio")) {
        const [y, used] = year(i + 1);
        push(i, 1 + used, `mt${MONTHS.indexOf(w) + 1}x${y}`);
        i += 1 + used;
      } else if (/^20\d{2}$/.test(w)) {
        push(i, 1, `yr${w}`);
        i += 1;
      } else out.push(this.words[i++]!);
    }
    // "de 10 a 12 de março": o primeiro dia herda o mês do segundo.
    for (let i = 0; i + 2 < out.length; i++) {
      const end = /^dt\d+x(\d+x\d+)$/.exec(out[i + 2]!.norm);
      if (end && /^\d{1,2}$/.test(out[i]!.norm) && /^(a|e|ate|ao)$/.test(out[i + 1]!.norm)) out[i]!.norm = `dt${Number(out[i]!.norm)}x${end[1]}`;
    }
    this.words = out;
  }

  private joined(): { text: string; starts: number[] } {
    let text = " ";
    const starts: number[] = [];
    for (const w of this.words) {
      starts.push(text.length);
      text += `${w.used ? GAP : w.norm} `;
    }
    return { text, starts };
  }

  /** Procura um padrão (com um espaço de cada lado) e marca as palavras dele como entendidas. */
  take(pattern: RegExp | string, tag: string, accept: (m: RegExpExecArray, first: number) => boolean | void = () => true): void {
    const { text, starts } = this.joined();
    const re = typeof pattern === "string" ? new RegExp(` (?:${pattern})(?= )`, "g") : new RegExp(pattern.source, "g");
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const [from, to] = [m.index + 1, m.index + m[0].length];
      const first = starts.findIndex((s) => s >= from);
      if (first < 0 || accept(m, first) === false) {
        re.lastIndex = m.index + 1;
        continue;
      }
      this.words.forEach((w, i) => {
        if (starts[i]! >= from && starts[i]! < to && w.norm !== ",") w.used = tag;
      });
    }
  }

  mark(from: number, count: number, tag: string): void {
    for (let i = from; i < from + count; i++) if (this.words[i]) this.words[i]!.used = tag;
  }

  /** A palavra ainda não foi entendida e não é uma vírgula. */
  free(i: number): boolean {
    const w = this.words[i];
    return w !== undefined && !w.used && w.norm !== ",";
  }

  /**
   * O que sobrou. Palavras seguidas formam uma expressão; "e", "ou" e a vírgula separam alternativas; e o que já
   * foi entendido separa partes, que se somam ("hackathon" ... "mulheres"). As palavras marcadas com "topic" ficam inteiras.
   * `late` só é ruído no começo da frase, até a primeira palavra de conteúdo ou de `starts`.
   */
  leftovers(noise: ReadonlySet<string>, { late, starts }: { late?: ReadonlySet<string>; starts?: RegExp } = {}): string[][] {
    const parts: string[][] = [];
    let part: string[] = [];
    let current: string[] = [];
    let content = false;
    const closePhrase = () => {
      if (current.length) part.push(current.join(" "));
      current = [];
    };
    const closePart = () => {
      closePhrase();
      if (part.length) parts.push(part);
      part = [];
    };
    this.words.forEach((w, i) => {
      const topic = w.used === "topic";
      if (w.used && !topic) return closePart();
      if (!topic && /^(,|e|ou)$/.test(w.norm)) return closePhrase();
      if (!topic && noise.has(w.norm) && !(content && late?.has(w.norm))) {
        // Dentro de uma expressão, "de" fica: "banco de dados".
        const next = this.words[i + 1];
        const goesOn = next && (next.used ? next.used === "topic" : next.norm !== "," && !noise.has(next.norm));
        if (current.length && OF_WORDS.has(w.norm) && goesOn) current.push(w.raw);
        content ||= starts?.test(w.norm) ?? false;
        return;
      }
      if (!topic && (/^\d+$/.test(w.norm) || w.norm.length < 2)) return;
      content = true;
      current.push(w.raw);
    });
    closePart();
    return parts;
  }

  /** As datas que ninguém usou não servem de palavra-chave. */
  ignoreDates(): void {
    for (const w of this.words) if (!w.used && DATE_WORD.test(w.norm)) w.used = "ignored";
  }

  /** Trechos marcados com "ignored", como a pessoa os escreveu. */
  ignored(): string[] {
    const out: string[] = [];
    this.words.forEach((w, i) => {
      if (w.used !== "ignored") return;
      if (this.words[i - 1]?.used === "ignored" && out.length) out[out.length - 1] += ` ${w.raw}`;
      else out.push(w.raw);
    });
    return out;
  }
}
