import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Remote OK — API pública de vagas remotas, sem chave (https://remoteok.com/api, termos no primeiro item
 * da resposta e em https://remoteok.com/legal): citar o Remote OK como fonte e levar à página da vaga lá,
 * sem "nofollow" e sem usar o logotipo. A lista traz as cerca de 100 vagas mais recentes.
 */

export const REMOTEOK_URL = "https://remoteok.com/api";

interface RemoteOkJob {
  id?: string | number;
  position?: string;
  company?: string;
  location?: string;
  url?: string;
  date?: string;
  description?: string;
  salary_min?: number;
  salary_max?: number;
}

/** A API devolve UTF-8 lido como Latin-1 ("â\x80\x93" no lugar de "–"): refaz só os trechos que formam um caractere válido. */
export function repairEncoding(text: string): string {
  return text.replace(/[\u00c2-\u00f4][\u0080-\u00bf]{1,3}/g, (broken) => {
    const fixed = Buffer.from(broken, "latin1").toString("utf8");
    return fixed.includes("\ufffd") ? broken : fixed;
  });
}

/**
 * Frase que o site acrescenta contra candidaturas automáticas. A palavra e o código valem para quem abriu a
 * lista (o servidor do Farol), e não para a pessoa, que recebe os dela ao abrir a vaga no site.
 */
const CONTROL_PHRASE = /\s*Please mention the word \*\*[\s\S]*$/i;

export function parseRemoteOk(json: unknown): RawPosting[] {
  if (!Array.isArray(json)) throw new SourceError("Remote OK: resposta sem a lista de vagas.", "invalid_response");
  return (json as RemoteOkJob[])
    .filter((j) => j && j.id && j.url && j.position)
    .map((j) => {
      const text = (value: string | undefined) => repairEncoding(value ?? "").trim();
      const location = text(j.location).replace(/^all locations$/i, "Worldwide");
      return {
        externalId: String(j.id),
        url: j.url!,
        sourceUrl: j.url!,
        title: text(j.position),
        company: text(j.company) || null,
        // Sem local, o site só supõe que a vaga é aberta ao mundo todo: aqui ela fica sem local identificado.
        locationText: location || null,
        remoteRestriction: location || null,
        workMode: "REMOTE" as const,
        // Os valores são os que o site mostra em dólares por ano; 0 é "não informado".
        salary: j.salary_min || j.salary_max ? { min: j.salary_min || null, max: j.salary_max || null, currency: "USD", period: "YEAR" as const } : null,
        description: htmlToText(text(j.description)).replace(CONTROL_PHRASE, "") || null,
        // As etiquetas do site são genéricas (uma vaga jurídica vem com "cloud" e "full stack") e trariam vagas erradas.
        tags: [],
        postedAt: parseDate(j.date),
      } satisfies RawPosting;
    });
}

export async function fetchRemoteOk(): Promise<RawPosting[]> {
  const postings = parseRemoteOk(await fetchJson(REMOTEOK_URL, "Remote OK"));
  if (!postings.length) throw new SourceError("Remote OK: a lista veio vazia.", "invalid_response");
  return postings;
}
