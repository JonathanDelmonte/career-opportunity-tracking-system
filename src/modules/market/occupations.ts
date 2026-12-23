import { normalizeText } from "@/modules/sources/text";
import { technologiesIn } from "./technologies";

/**
 * Profissões acompanhadas e o código de cada uma nas classificações oficiais. Os países não separam as
 * profissões do mesmo jeito: quando o código de um país junta outras atividades, `notes` diz quais.
 * Outra área entra acrescentando profissões com os códigos dela.
 */

export type OccupationArea = "tech";

export const AREA_LABELS: Record<OccupationArea, string> = { tech: "Tecnologia" };

export interface Occupation {
  slug: string;
  area: OccupationArea;
  label: string;
  /** O que faz, em uma frase. */
  about: string;
  /** Estados Unidos: SOC 2018 / O*NET-SOC. */
  us?: string;
  /** Reino Unido: SOC 2020. */
  gb?: string;
  /** Canadá: NOC 2021. */
  ca?: string;
  /** Brasil: COD, na numeração do Censo 2022. */
  br?: string;
  /** Funções da pesquisa do Stack Overflow. */
  survey: readonly string[];
  /** Setor do índice de anúncios do Indeed mais próximo. */
  sector: "software" | "data" | "systems" | "support";
  /** O que o código de cada país junta ou deixa de fora. */
  notes?: Partial<Record<"US" | "GB" | "CA" | "BR", string>>;
  /** Títulos de vagas (texto sem acento, em minúsculas). */
  titles: RegExp;
}

export const OCCUPATIONS: readonly Occupation[] = [
  {
    slug: "desenvolvimento-de-software",
    area: "tech",
    label: "Desenvolvimento de software",
    about: "Cria e mantém sistemas e aplicativos: back-end, full stack e mobile.",
    us: "15-1252.00",
    gb: "2134",
    ca: "21232",
    br: "2.5.1.2",
    survey: ["Developer, full-stack", "Developer, back-end", "Developer, mobile", "Developer, desktop or enterprise applications", "Architect, software or solutions"],
    sector: "software",
    notes: {
      GB: "Inclui programadores e desenvolvedores de jogos.",
      CA: "Não inclui engenheiros de software, que ganham mais e têm código próprio.",
      BR: "Não inclui analistas de sistemas nem programadores de aplicações, que têm código próprio.",
    },
    titles: /\b(software|backend|back end|fullstack|full stack|mobile|android|ios|java|python|php|ruby|golang|node|kotlin|swift)\b.*\b(engineer|developer|dev|programmer|entwickler|entwicklerin|desenvolvedor|desenvolvedora|desarrollador|desarrolladora|developpeur|developpeuse|sviluppatore|programador|programadora|softwareentwickler|architect)\b|\b(softwareentwickler|softwareentwicklerin|softwareentwicklung|programador|programadora|desenvolvedor|desenvolvedora|desarrollador|desarrolladora|developpeur|sviluppatore|programmer|(?<!property |business |land |real estate )developer(?! (advocate|relations|marketing|evangelist))|sde|dev|(forward deployed|founding|principal|applications?) engineer|tech lead)\b|\bengenheir[oa] de software\b|(^| )(c#|c\+\+|net|net core) (software )?(engineer|developer|entwickler)\b/,
  },
  {
    slug: "desenvolvimento-web",
    area: "tech",
    label: "Desenvolvimento web e front-end",
    about: "Constrói sites e a parte dos sistemas que as pessoas veem e usam.",
    us: "15-1254.00",
    ca: "21234",
    br: "2.5.1.3",
    survey: ["Developer, front-end"],
    sector: "software",
    notes: { BR: "Inclui quem trabalha com multimídia." },
    titles: /\b(frontend|front end|web|webflow|wordpress|react|angular|vue)\b.*\b(engineer|developer|dev|entwickler|entwicklerin|desenvolvedor|desenvolvedora|desarrollador|desarrolladora|developpeur|developpeuse|sviluppatore|programador|programadora)\b|\b(desenvolvedor|desenvolvedora|desarrollador|desarrolladora|developpeur|sviluppatore|programador|programadora|engenheir[oa])\b.*\b(frontend|front end|web)\b/,
  },
  {
    slug: "ciencia-de-dados",
    area: "tech",
    label: "Ciência de dados e IA",
    about: "Cria modelos estatísticos e de aprendizado de máquina para prever e automatizar.",
    us: "15-2051.00",
    gb: "2433",
    ca: "21211",
    survey: ["Data scientist", "AI/ML engineer", "Applied scientist"],
    sector: "data",
    notes: { GB: "O código junta cientistas de dados com atuários, economistas e estatísticos." },
    titles: /\b(data scientist|cientista de dados|cientifico de datos|cientifica de datos|machine learning|ml engineer|ai engineer|mlops|deep learning|ki entwickler|engenheir[oa] de (ia|machine learning)|inteligencia artificial|applied scientist|research (scientist|engineer)|foundation models?|ai (architect|research|scientist)|llm)\b/,
  },
  {
    slug: "analise-de-dados",
    area: "tech",
    label: "Análise de dados e BI",
    about: "Transforma dados em relatórios, painéis e respostas para decisões.",
    gb: "3544",
    survey: ["Data or business analyst"],
    sector: "data",
    titles: /\b(data analyst|analista de dados|analista de datos|datenanalyst|datenanalystin|business intelligence|bi (analyst|developer|engineer|consultant)|analista de bi|analytics (engineer|analyst|manager|consultant)|product analyst|power bi)\b/,
  },
  {
    slug: "engenharia-de-dados",
    area: "tech",
    label: "Engenharia de dados e bancos de dados",
    about: "Organiza, integra e protege os dados que os sistemas e as análises usam.",
    us: "15-1243.00",
    gb: "3133",
    ca: "21223",
    br: "2.5.2.1",
    survey: ["Data engineer", "Database administrator or engineer"],
    sector: "data",
    notes: {
      US: "O código é o de arquitetos de bancos de dados, que inclui quem projeta data warehouses.",
      GB: "O código junta administradores de bancos de dados com técnicos de conteúdo web. Engenheiros de dados ficam em outro, com salários mais altos.",
      CA: "O código junta analistas e administradores de bancos de dados.",
    },
    titles: /\b(data engineer|data engineering|engenheir[oa] de dados|ingenier[oa] de datos|dateningenieur|database|dba|data architect|data platform|data warehouse|etl|administrador de banco de dados|datenbank)\b/,
  },
  {
    slug: "infraestrutura-e-nuvem",
    area: "tech",
    label: "Infraestrutura, nuvem e DevOps",
    about: "Mantém servidores, redes e nuvem no ar, com automação.",
    us: "15-1244.00",
    gb: "2137",
    ca: "22220",
    br: "2.5.2.2",
    survey: ["DevOps engineer or professional", "Cloud infrastructure engineer", "System administrator"],
    sector: "systems",
    notes: {
      US: "O código é o de administradores de redes e sistemas. DevOps e nuvem costumam ganhar mais.",
      GB: "O código é o de profissionais de redes. DevOps fica em outro.",
      CA: "O código é o de técnicos de redes e web.",
    },
    titles: /\b(devops|sre|site reliability|cloud|platform engineer|data cent(er|re) (engineer|technician)|it (administrator|system engineer|systems engineer)|infrastructure|infraestrutura|infraestructura|sysadmin|system administrator|systems administrator|systems engineer|systemadministrator|systemadministratorin|administrador de sistemas|network (engineer|administrator|architect)|analista de redes|kubernetes|devsecops|linux)\b/,
  },
  {
    slug: "seguranca-da-informacao",
    area: "tech",
    label: "Segurança da informação",
    about: "Protege sistemas e dados, investiga ataques e corrige falhas.",
    us: "15-1212.00",
    gb: "2135",
    ca: "21220",
    br: "2.5.2.9",
    survey: ["Cybersecurity or InfoSec professional"],
    sector: "support",
    notes: { BR: "O código junta segurança com outros especialistas em redes e bancos de dados." },
    titles: /\b(security (engineer|analyst|architect|consultant|specialist|researcher|operations|manager)|cyber ?security|cyber security|infosec|information security|seguranca da informacao|ciberseguranca|ciberseguridad|it sicherheit|pentester|penetration tester|soc analyst|application security|appsec|(iam|pki)( iam)? engineer)\b/,
  },
  {
    slug: "qualidade-de-software",
    area: "tech",
    label: "Qualidade e testes de software",
    about: "Testa sistemas antes de chegarem às pessoas e automatiza essas verificações.",
    us: "15-1253.00",
    gb: "2136",
    ca: "22222",
    survey: ["Developer, QA or test"],
    sector: "software",
    titles: /\b(qa|quality assurance|sdet|test (engineer|automation|analyst|manager|lead)|software tester|tester|testador|testadora|analista de (testes|qualidade de software)|softwaretester|testautomatisierung|automacao de testes)\b/,
  },
  {
    slug: "suporte-tecnico",
    area: "tech",
    label: "Suporte técnico",
    about: "Ajuda as pessoas a usar sistemas e equipamentos e resolve problemas.",
    us: "15-1232.00",
    gb: "3132",
    ca: "22221",
    br: "3.5.1.2",
    survey: ["Support engineer or analyst"],
    sector: "support",
    titles: /\b(technical support|it support|tech support|support (engineer|specialist|technician|analyst)|help ?desk|help desk|service desk|desktop support|suporte tecnico|suporte de ti|analista de suporte|tecnico de (informatica|suporte|ti)|soporte tecnico|it systemelektroniker|fachinformatiker|fachinformatikerin|1st level|2nd level|technicien support|supporto tecnico)\b/,
  },
  {
    slug: "analise-de-sistemas",
    area: "tech",
    label: "Análise de sistemas e de negócios",
    about: "Entende a necessidade da empresa e define como os sistemas vão atender.",
    us: "15-1211.00",
    gb: "2133",
    ca: "21221",
    br: "2.5.1.1",
    survey: [],
    sector: "systems",
    notes: {
      GB: "O código junta analistas com arquitetos de sistemas e engenheiros de dados.",
      BR: "No Brasil, muita gente que programa tem o cargo de analista de sistemas.",
    },
    titles: /\b(systems? analyst|business analyst|analista de (sistemas|negocios|requisitos)|solutions? (architect|engineer|consultant)|it consultant|erp|sap|salesforce|dynamics 365|systemanalytiker|it berater|it beraterin)\b/,
  },
  {
    slug: "design-digital",
    area: "tech",
    label: "Design de produto digital",
    about: "Desenha telas e experiências de uso de sites e aplicativos (UX e UI).",
    us: "15-1255.00",
    gb: "2141",
    ca: "21233",
    br: "2.1.6.6",
    survey: ["UX, Research Ops or UI design professional"],
    sector: "software",
    notes: {
      CA: "O código é o de designers de sites.",
      BR: "O código é o de desenhistas gráficos e de multimídia, bem mais amplo e com salários mais baixos.",
    },
    titles: /\b(ux|ui|user experience|user interface)\b.*\b(design|designer|designerin|research|researcher|writer|lead|specialist|especialista)\b|\b(product designer|interaction designer|web designer|webdesigner|design system|(designer|design) de (produto|interface|interacao|ux|ui|interfaces))\b/,
  },
  {
    slug: "gestao-de-ti",
    area: "tech",
    label: "Gestão de tecnologia",
    about: "Lidera equipes, projetos e orçamento de tecnologia.",
    us: "11-3021.00",
    gb: "2132",
    ca: "20012",
    br: "1.3.3",
    survey: ["Engineering manager"],
    sector: "systems",
    titles: /\b((?<!equipment )engineering (manager|director|lead|leader)|it manager|head of (engineering|it|technology|software|data)|cto|cio|vp (of )?engineering|director of (engineering|it|technology)|gerente de (ti|tecnologia|engenharia)|it leiter|it leiterin|tech lead manager|it director|software development manager)\b/,
  },
  {
    slug: "gestao-de-projetos-de-ti",
    area: "tech",
    label: "Projetos e produtos de tecnologia",
    about: "Planeja entregas, prioridades e equipes de projetos e produtos digitais.",
    us: "15-1299.09",
    gb: "2131",
    survey: ["Project manager", "Product manager"],
    sector: "systems",
    notes: { US: "O código junta gestores de projetos com outras ocupações de computação." },
    titles: /\b(product owner|scrum master|agile coach|technical (program|project|product) manager|(it|software|digital|tech) (project|program|product) manager|product manager|gerente de projetos? (de )?(ti|tecnologia|software)|gerente de produto digital|(it|software) (projektmanager|projektmanagerin|projektleiter|projektleiterin)|chef de projet (digital|it|informatique))\b/,
  },
  {
    slug: "sistemas-embarcados",
    area: "tech",
    label: "Hardware e sistemas embarcados",
    about: "Projeta equipamentos e o software que roda dentro deles.",
    us: "17-2061.00",
    ca: "21311",
    br: "2.1.5.2",
    survey: ["Developer, embedded applications or devices"],
    sector: "software",
    notes: { BR: "O código é o de engenheiros eletrônicos." },
    titles: /\b(embedded|firmware|hardware (design|engineer|developer|entwickler|architect)|fpga|asic|rtl|vlsi|iot|robotics|robotica|sistemas embarcados|eingebettete|pcb|electronics engineer|hardwareentwickler)\b/,
  },
];

const BY_SLUG = new Map(OCCUPATIONS.map((o) => [o.slug, o]));

export const OCCUPATION_OPTIONS = OCCUPATIONS.map((o) => ({ value: o.slug, label: o.label }));
export const occupationBySlug = (slug: string | null | undefined): Occupation | undefined => (slug ? BY_SLUG.get(slug) : undefined);
export const occupationLabel = (slug: string): string => BY_SLUG.get(slug)?.label ?? "Tecnologia em geral";
/** Nome no meio de uma frase: "ciência de dados e IA". */
export const occupationInText = (o: Pick<Occupation, "label">): string => o.label.replace(/^./, (l) => l.toLowerCase());

/** Engenharias de outras áreas e trabalho comercial, que dividem palavras com a tecnologia ("Systems Engineer", "Cloud Sales"). */
const OTHER_FIELDS =
  /\b(business development|sales|presales|account (manager|executive)|recruiter|recruiting|talent|vertrieb|vendas|electrical|mechanical|mechatronics?|high voltage|structures?|flight|propulsion|manufacturing|process engineer|civil|chemical|quantum|lab|biolog\w*|bioengineer|mbse)\b/;

/** Do mais específico para o mais amplo: "Data Engineering Manager" é gestão, "React Developer" é web. */
const TITLE_ORDER = [
  "gestao-de-ti",
  "gestao-de-projetos-de-ti",
  "seguranca-da-informacao",
  "qualidade-de-software",
  "ciencia-de-dados",
  "engenharia-de-dados",
  "analise-de-dados",
  "sistemas-embarcados",
  "design-digital",
  "infraestrutura-e-nuvem",
  "suporte-tecnico",
  "desenvolvimento-web",
  "desenvolvimento-de-software",
  "analise-de-sistemas",
].map((slug) => BY_SLUG.get(slug)!);

const BUILDER = /\b(engineer|engineering|engenheir[oa]|entwickler|entwicklerin|ingenieur|lead|specialist|especialista)\b/;

/** Profissão de uma vaga pelo título. Null quando o título não é de tecnologia. */
export function occupationFromTitle(title: string): Occupation | null {
  const text = normalizeText(title);
  if (OTHER_FIELDS.test(text)) return null;
  const known = TITLE_ORDER.find((o) => o.titles.test(text));
  if (known) return known;
  // "Product Engineer (TypeScript, React)": o nome não diz a área, mas as tecnologias dizem.
  return BUILDER.test(text) && technologiesIn(title).length ? BY_SLUG.get("desenvolvimento-de-software")! : null;
}
