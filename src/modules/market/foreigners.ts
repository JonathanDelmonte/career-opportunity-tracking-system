import { EU_MEMBERS } from "@/lib/countries";
import { formatMoney } from "./format";

/**
 * Condições para profissionais estrangeiros, só com o que as páginas oficiais dizem e a data da consulta.
 * Onde a página oficial não pôde ser lida, fica o endereço dela, sem números.
 */

export interface SalaryFloor {
  value: number;
  currency: string;
  per: "year" | "month";
  /** Para quem vale ("menos de 30 anos"). */
  who: string;
}

export const formatFloor = (f: SalaryFloor) => `${formatMoney(f.value, f.currency)} por ${f.per === "year" ? "ano" : "mês"}`;

export interface WorkRoute {
  name: string;
  floors: SalaryFloor[];
  /** Exigências e regras, uma por linha. */
  rules: string[];
  url: string;
  source: string;
}

export interface ForeignerInfo {
  country: string;
  routes: WorkRoute[];
  /** Página oficial de imigração. */
  official: { name: string; url: string };
}

/** Data em que as páginas oficiais foram lidas. */
export const FOREIGNERS_CHECKED = "2026-12-23";

const EU_PORTAL = { name: "Portal de Imigração da União Europeia", url: "https://home-affairs.ec.europa.eu/policies/migration-and-asylum/eu-immigration-portal_en" } as const;

/** Vale nos 25 países da UE que aplicam a diretiva do Cartão Azul. */
const BLUE_CARD: WorkRoute = {
  name: "Cartão Azul da União Europeia",
  floors: [],
  rules: [
    "Contrato ou oferta de emprego qualificado por pelo menos 6 meses.",
    "Diploma de curso superior de 3 anos ou mais. Em profissões de tecnologia, experiência no nível de um diploma pode substituir.",
    "Salário entre 1 e 1,6 vez a média bruta anual do país, conforme a regra de cada um.",
    "Depois de 12 meses, dá para pedir o cartão em outro país da UE.",
  ],
  url: "https://home-affairs.ec.europa.eu/policies/migration-and-asylum/eu-immigration-portal/eu-blue-card_en",
  source: "Comissão Europeia",
};
/** Países da UE em que o Cartão Azul não existe. */
const WITHOUT_BLUE_CARD = ["DK", "IE"];

const ROUTES: Record<string, WorkRoute[]> = {
  DE: [
    {
      name: "Cartão Azul da União Europeia",
      floors: [
        { value: 50_700, currency: "EUR", per: "year", who: "regra geral em 2026" },
        { value: 45_934.2, currency: "EUR", per: "year", who: "profissões em falta (TI entre elas) e recém-formados, com aprovação da Agência Federal de Emprego" },
      ],
      rules: [
        "Diploma reconhecido, ou, em TI, pelo menos 3 anos de experiência de nível acadêmico nos últimos 7 anos.",
        "O cartão não exige alemão. A vaga pode exigir.",
        "Dura o tempo do contrato mais três meses, e a família pode acompanhar.",
      ],
      url: "https://www.arbeitsagentur.de/vor-ort/zav/working-and-living-in-germany/iss-en/issue-03-2026/blue-card",
      source: "Agência Federal de Emprego da Alemanha",
    },
  ],
  PT: [
    {
      name: "Residência para atividade altamente qualificada (artigo 90.º)",
      floors: [
        { value: 2157, currency: "EUR", per: "month", who: "regra geral, 1,5 vez o salário médio nacional" },
        { value: 1725.6, currency: "EUR", per: "month", who: "dirigentes e especialistas, como os de TI, 1,2 vez o salário médio" },
      ],
      rules: [
        "Também vale o critério do IAS, mais baixo: 3 vezes o valor dele, ou 2 vezes (€ 1.018,52) para dirigentes e especialistas.",
        "Contrato de trabalho e prova de qualificação ou especialização.",
        "Residência de 2 anos, renovável de 3 em 3.",
        "Os valores são os da página da AIMA, com salário médio de 2023 e IAS de 2024.",
      ],
      url: "https://aima.gov.pt/pt/trabalhar/autorizacao-de-residencia-para-atividade-altamente-qualificada-art-90-o",
      source: "AIMA",
    },
  ],
  FR: [
    {
      name: "Cartão de residência Talent, assalariado qualificado",
      floors: [{ value: 39_582, currency: "EUR", per: "year", who: "salário bruto mínimo" }],
      rules: [
        "Três caminhos: mestrado feito na França, contratação por empresa inovadora em pesquisa e desenvolvimento ou transferência dentro do mesmo grupo.",
        "Dura o tempo do contrato, até 4 anos, e a família pode acompanhar.",
      ],
      url: "https://www.service-public.gouv.fr/particuliers/vosdroits/F16922",
      source: "Service Public",
    },
    {
      name: "Cartão Azul da União Europeia",
      floors: [{ value: 59_373, currency: "EUR", per: "year", who: "1,5 vez o salário médio de referência" }],
      rules: [
        "Diploma de 3 anos ou 5 anos de experiência no mesmo nível. Em gestão e administração de sistemas, bastam 3 anos.",
        "Contrato de 6 meses ou mais. A empresa não precisa pedir autorização de trabalho.",
      ],
      url: "https://www.service-public.gouv.fr/particuliers/vosdroits/F16922",
      source: "Service Public",
    },
  ],
  NL: [
    {
      name: "Migrante altamente qualificado (kennismigrant)",
      floors: [
        { value: 5942, currency: "EUR", per: "month", who: "30 anos ou mais, em 2026" },
        { value: 4357, currency: "EUR", per: "month", who: "menos de 30 anos, em 2026" },
        { value: 3122, currency: "EUR", per: "month", who: "até 3 anos depois de se formar, nas condições da página" },
      ],
      rules: ["A empresa precisa ser patrocinadora reconhecida pelo IND, e é ela quem faz o pedido.", "Os valores são brutos, sem o adicional de férias, e mudam todo 1º de janeiro."],
      url: "https://ind.nl/en/required-amounts-income-requirements",
      source: "IND, serviço de imigração dos Países Baixos",
    },
    {
      name: "Cartão Azul da União Europeia",
      floors: [
        { value: 5942, currency: "EUR", per: "month", who: "regra geral em 2026" },
        { value: 4754, currency: "EUR", per: "month", who: "até 3 anos depois de se formar" },
      ],
      rules: ["Diploma de curso superior ou experiência equivalente nas profissões da diretiva."],
      url: "https://ind.nl/en/required-amounts-income-requirements",
      source: "IND, serviço de imigração dos Países Baixos",
    },
  ],
  IE: [
    {
      name: "Critical Skills Employment Permit",
      floors: [
        { value: 40_904, currency: "EUR", per: "year", who: "profissões da lista de habilidades críticas, com diploma" },
        { value: 36_848, currency: "EUR", per: "year", who: "as mesmas profissões, até 12 meses depois de se formar" },
        { value: 68_911, currency: "EUR", per: "year", who: "outras profissões" },
      ],
      rules: [
        "Oferta de emprego de 2 anos. A pessoa ou a empresa pode fazer o pedido.",
        "Metade da equipe da empresa precisa ser do Espaço Econômico Europeu, com exceção para startups apoiadas pelo governo.",
        "Ao fim da permissão, dá para pedir residência sem nova permissão de trabalho.",
      ],
      url: "https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/permit-types/critical-skills-employment-permit/",
      source: "Department of Enterprise, Tourism and Employment",
    },
  ],
  GB: [
    {
      name: "Skilled Worker visa",
      floors: [{ value: 41_700, currency: "GBP", per: "year", who: "ou o valor da profissão, se for maior" }],
      rules: [
        "Oferta de uma empresa com licença para patrocinar.",
        "Inglês B2 comprovado.",
        "Valores da profissão: programação e desenvolvimento £ 54.700; segurança £ 48.500; análise e arquitetura £ 54.900; redes £ 45.600; suporte de sistemas e DevOps £ 52.300.",
      ],
      url: "https://www.gov.uk/skilled-worker-visa/your-job",
      source: "Governo do Reino Unido",
    },
  ],
  CA: [
    {
      name: "Global Talent Stream",
      floors: [],
      rules: [
        "A lista inclui engenharia e desenvolvimento de software, programação, desenvolvimento web e técnicos de redes.",
        "É a empresa quem pede: paga mil dólares canadenses por posição e oferece pelo menos o salário de mercado.",
      ],
      url: "https://www.canada.ca/en/employment-social-development/services/foreign-workers/global-talent/requirements.html",
      source: "Governo do Canadá",
    },
    {
      name: "Express Entry, residência permanente por convite",
      floors: [],
      rules: [
        "Nas rodadas de ciência e tecnologia, a única profissão de TI hoje é segurança da informação, com 12 meses de trabalho em tempo integral nos últimos 3 anos.",
        "A exigência de inglês ou francês muda a cada rodada.",
      ],
      url: "https://www.canada.ca/en/immigration-refugees-citizenship/services/immigrate-canada/express-entry/rounds-invitations/category-based-selection.html",
      source: "Governo do Canadá",
    },
  ],
  US: [
    {
      name: "H-1B",
      floors: [],
      rules: [
        "Função que exige diploma da área ou equivalente. É a empresa quem faz o pedido.",
        "São 65 mil vistos por ano fiscal, mais 20 mil para quem fez mestrado ou doutorado nos Estados Unidos.",
        "A cobrança de US$ 100 mil por pedido foi anulada na Justiça em 8 de junho de 2026. O governo pretende retomá-la se a decisão cair.",
      ],
      url: "https://www.uscis.gov/working-in-the-united-states/h-1b-specialty-occupations",
      source: "USCIS",
    },
  ],
};

/** Páginas oficiais que abriram na conferência. Os outros países da UE usam o portal da Comissão. */
const OFFICIAL: Record<string, { name: string; url: string }> = {
  AT: { name: "Migração para a Áustria", url: "https://www.migration.gv.at/en/types-of-immigration/permanent-immigration/" },
  LU: { name: "Guichet.lu", url: "https://guichet.public.lu/en/citoyens/immigration.html" },
  SE: { name: "Agência Sueca de Migração", url: "https://www.migrationsverket.se/en.html" },
  IT: { name: "Portal Integrazione Migranti", url: "https://integrazionemigranti.gov.it/it-it/" },
  NO: { name: "UDI, Direção de Imigração da Noruega", url: "https://www.udi.no/en/want-to-apply/work-immigration/" },
  IS: { name: "Direção de Imigração da Islândia", url: "https://island.is/en/o/directorate-of-immigration" },
  AU: { name: "Visto Skills in Demand", url: "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/skills-in-demand-visa-subclass-482" },
  NZ: { name: "Immigration New Zealand", url: "https://www.immigration.govt.nz/work/" },
  SG: { name: "Employment Pass", url: "https://www.mom.gov.sg/passes-and-permits/employment-pass" },
  JP: { name: "Agência de Imigração do Japão", url: "https://www.moj.go.jp/isa/" },
  KR: { name: "Hi Korea", url: "https://www.hikorea.go.kr/Main.pt?locale=en" },
  IL: { name: "Autoridade de População e Imigração", url: "https://www.gov.il/en/departments/population_and_immigration_authority/govil-landing-page" },
  AE: { name: "Portal do governo dos Emirados", url: "https://u.ae/en/information-and-services/visa-and-emirates-id/residence-visas" },
  IN: { name: "Visto da Índia", url: "https://indianvisaonline.gov.in/" },
  MX: { name: "Instituto Nacional de Migración", url: "https://www.gob.mx/inm" },
  AR: { name: "Migraciones", url: "https://www.argentina.gob.ar/migraciones" },
  CL: { name: "Servicio Nacional de Migraciones", url: "https://serviciomigraciones.cl/" },
  UY: { name: "Dirección Nacional de Migración", url: "https://www.gub.uy/ministerio-interior/direccion-nacional-migracion" },
  PY: { name: "Migraciones", url: "https://migraciones.gov.py/" },
  PE: { name: "Migraciones", url: "https://www.gob.pe/migraciones" },
  ZA: { name: "Department of Home Affairs", url: "https://www.dha.gov.za/" },
  TR: { name: "Presidência de Gestão da Migração", url: "https://en.goc.gov.tr/" },
  UA: { name: "Serviço Estatal de Migração", url: "https://dmsu.gov.ua/en-home.html" },
};

/** Regras de um país para quem não tem direito de trabalho. Null quando não há página oficial conferida. */
export function foreignerInfo(country: string): ForeignerInfo | null {
  const own = ROUTES[country];
  const member = EU_MEMBERS.includes(country);
  const routes = own ?? (member && !WITHOUT_BLUE_CARD.includes(country) ? [BLUE_CARD] : []);
  const official = OFFICIAL[country] ?? (own ? { name: own[0]!.source, url: own[0]!.url } : member ? EU_PORTAL : null);
  return official ? { country, routes, official } : null;
}
