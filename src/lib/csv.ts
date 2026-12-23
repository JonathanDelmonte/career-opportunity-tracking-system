/** CSV (RFC 4180): leitura de uma linha e escrita de uma tabela. */

/** Campos de uma linha. Aceita aspas e vírgulas dentro delas; não aceita quebra de linha dentro do campo. */
export function parseCsvLine(line: string, separator = ","): string[] {
  if (!line.includes('"')) return line.split(separator);
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (line[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      fields.push(field);
      field = "";
    } else field += ch;
  }
  fields.push(field);
  return fields;
}

/** Linhas de um CSV pequeno como objetos, pelo cabeçalho. */
export function parseCsv(text: string, separator = ","): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const header = parseCsvLine(lines[0] ?? "", separator);
  return lines.slice(1).map((line) => {
    const fields = parseCsvLine(line, separator);
    return Object.fromEntries(header.map((name, i) => [name, fields[i] ?? ""]));
  });
}

/** Começo que planilhas interpretam como fórmula. */
const FORMULA = /^[=+\-@\t\r]/;

function csvField(value: string | number | null | undefined, separator: string): string {
  if (value === null || value === undefined) return "";
  // Vírgula decimal, como as planilhas em português esperam.
  if (typeof value === "number") return String(value).replace(".", separator === ";" ? "," : ".");
  const text = FORMULA.test(value) ? `'${value}` : value;
  return text.includes(separator) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Tabela em CSV com ponto e vírgula e marca de UTF-8: abre certo no Excel em português. */
export function toCsv(header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[], separator = ";"): string {
  return `\uFEFF${[header, ...rows].map((row) => row.map((v) => csvField(v, separator)).join(separator)).join("\r\n")}\r\n`;
}
