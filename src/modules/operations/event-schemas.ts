import { z } from "zod";
import { bool, lines, str, strList } from "@/lib/forms";
import { EVENT_CATEGORIES, type EventCategory } from "@/modules/events/categories";
import { HORIZON_OPTIONS, isPlaceCode, narrowPlaces } from "@/modules/events/criteria";
import { LIMITS } from "@/modules/events/params";
import { EVENT_INTERVALS, EVENT_SEARCH_SOURCES } from "@/modules/events/types";
import { AD_LANGUAGE_CODES } from "./options";
import { enumList, operationName, terms } from "./schemas";

const FORMATS = ["ONSITE", "ONLINE", "HYBRID"] as const;

const places = (message: string) =>
  z
    .array(z.string())
    .transform((v) => [...new Set(v.map((c) => c.toUpperCase()))])
    .refine((v) => v.every(isPlaceCode), message)
    .pipe(z.array(z.string()).max(LIMITS.places, `No máximo ${LIMITS.places} lugares`));

/** Uma opção de uma lista de números; vazio quer dizer "sem escolha". */
const oneOf = (options: readonly number[], message: string) => z.number({ error: message }).refine((n) => options.includes(n), message);

export const eventOperationSchema = z
  .object({
    name: operationName,
    categories: enumList(EVENT_CATEGORIES as [EventCategory, ...EventCategory[]]),
    keywords: terms(LIMITS.keywords, "palavra-chave"),
    excludedKeywords: terms(LIMITS.excluded, "palavra excluída"),
    places: places("Lugar inválido"),
    cities: terms(LIMITS.cities, "cidade"),
    excludedCountries: places("País inválido"),
    formats: enumList(FORMATS),
    horizonDays: oneOf(HORIZON_OPTIONS, "Escolha um período da lista"),
    freeOnly: z.boolean(),
    languages: enumList(AD_LANGUAGE_CODES),
    sources: enumList(EVENT_SEARCH_SOURCES),
    intervalMinutes: oneOf(EVENT_INTERVALS, "Escolha uma frequência da lista"),
    autoRun: z.boolean(),
    notify: z.boolean(),
    notifyOutside: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (!v.sources.length) ctx.addIssue({ code: "custom", path: ["sources"], message: "Escolha pelo menos uma fonte" });
    if (!v.categories.length && !v.keywords.length && !v.places.length && !v.cities.length)
      ctx.addIssue({ code: "custom", path: ["categories"], message: "Escolha pelo menos uma categoria, uma palavra-chave ou um lugar" });
    if (v.sources.includes("web") && !v.categories.length && !v.keywords.length)
      ctx.addIssue({ code: "custom", path: ["sources"], message: "A busca na web precisa de uma categoria ou de uma palavra-chave" });
  })
  .transform(narrowPlaces);

export type EventOperationInput = z.output<typeof eventOperationSchema>;

export function readEventOperationForm(fd: FormData) {
  return {
    name: str(fd, "name"),
    categories: strList(fd, "categories"),
    keywords: lines(fd, "keywords"),
    excludedKeywords: lines(fd, "excludedKeywords"),
    places: strList(fd, "places"),
    cities: lines(fd, "cities"),
    excludedCountries: strList(fd, "excludedCountries"),
    formats: strList(fd, "formats"),
    horizonDays: Number(str(fd, "horizonDays")),
    freeOnly: bool(fd, "freeOnly"),
    languages: strList(fd, "languages"),
    sources: strList(fd, "sources"),
    intervalMinutes: Number(str(fd, "intervalMinutes")),
    autoRun: bool(fd, "autoRun"),
    notify: bool(fd, "notify"),
    notifyOutside: bool(fd, "notifyOutside"),
  };
}
