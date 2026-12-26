import { slugsFor } from "@/lib/search-params";
import { normalizeText } from "./text";

/** Áreas profissionais das vagas, na ordem dos formulários e filtros. */
export const AREA_LABELS = {
  SOFTWARE: "Software e sistemas",
  DATA: "Dados e IA",
  IT: "TI e infraestrutura",
  PRODUCT: "Produtos e projetos",
  DESIGN: "Design e criação",
  MARKETING: "Marketing e comunicação",
  SALES: "Vendas e negócios",
  SUPPORT: "Atendimento",
  MANAGEMENT: "Administração e gestão",
  FINANCE: "Finanças e contabilidade",
  HR: "Recursos humanos",
  LEGAL: "Jurídico",
  ENGINEERING: "Engenharia, indústria e obras",
  LOGISTICS: "Logística e transporte",
  AGRO: "Agro e meio ambiente",
  HEALTH: "Saúde e cuidados",
  EDUCATION: "Educação e pesquisa",
  SERVICES: "Comércio e serviços",
} as const;

export type Area = keyof typeof AREA_LABELS;

export const AREAS = Object.keys(AREA_LABELS) as [Area, ...Area[]];
export const AREA_OPTIONS = AREAS.map((value) => ({ value, label: AREA_LABELS[value] }));
/** Nos endereços: "Finanças e contabilidade" ↔ "financas". */
export const AREA_SLUGS = slugsFor(Object.fromEntries(AREAS.map((area) => [area, normalizeText(AREA_LABELS[area]).split(" ")[0]!])) as Record<Area, string>);

/** Guardado quando nem o título nem as etiquetas dizem a área. Diferente de nulo, que é "ainda não olhado". */
export const UNKNOWN_AREA = "OTHER";
export const UNKNOWN_AREA_LABEL = "Área não identificada";

export const isArea = (value: unknown): value is Area => typeof value === "string" && Object.hasOwn(AREA_LABELS, value);
export const areaLabel = (value: string | null): string => (isArea(value) ? AREA_LABELS[value] : UNKNOWN_AREA_LABEL);
