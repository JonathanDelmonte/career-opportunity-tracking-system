import { normalizeText } from "@/modules/sources/text";

/**
 * Categorias de eventos e a classificação por regras, em seis idiomas (pt, en, es, fr, it, de).
 *
 * `theme` é o assunto (tecnologia, finanças...); `type` é o tipo de encontro (workshop, feira...).
 * Nos filtros, os assuntos somam entre si, os tipos também, e os dois grupos se combinam:
 * "Workshop" + "Inteligência artificial" mostra só workshops de IA.
 */
export const EVENT_CATEGORY_LIST = [
  { code: "TECHNOLOGY", slug: "tecnologia", label: "Tecnologia", group: "theme" },
  { code: "AI", slug: "inteligencia-artificial", label: "Inteligência artificial", group: "theme" },
  { code: "SOFTWARE", slug: "desenvolvimento-de-software", label: "Desenvolvimento de software", group: "theme" },
  { code: "ENTREPRENEURSHIP", slug: "empreendedorismo", label: "Empreendedorismo", group: "theme" },
  { code: "STARTUPS", slug: "startups", label: "Startups", group: "theme" },
  { code: "INNOVATION", slug: "inovacao", label: "Inovação", group: "theme" },
  { code: "BUSINESS", slug: "negocios", label: "Negócios", group: "theme" },
  { code: "MARKETING", slug: "marketing", label: "Marketing", group: "theme" },
  { code: "FINANCE", slug: "financas", label: "Finanças", group: "theme" },
  { code: "DESIGN", slug: "design", label: "Design", group: "theme" },
  { code: "AUDIOVISUAL", slug: "audiovisual", label: "Audiovisual", group: "theme" },
  { code: "ENGINEERING", slug: "engenharia", label: "Engenharia", group: "theme" },
  { code: "SCIENCE", slug: "ciencia", label: "Ciência", group: "theme" },
  { code: "EDUCATION", slug: "educacao", label: "Educação", group: "theme" },
  { code: "CAREER", slug: "carreira", label: "Carreira", group: "theme" },
  { code: "WORKSHOP", slug: "workshops", label: "Workshops", group: "type" },
  { code: "CONFERENCE", slug: "congressos", label: "Congressos e conferências", group: "type" },
  { code: "TRADE_FAIR", slug: "feiras-profissionais", label: "Feiras profissionais", group: "type" },
  { code: "UNIVERSITY", slug: "eventos-universitarios", label: "Eventos universitários", group: "type" },
  { code: "NETWORKING", slug: "networking", label: "Networking", group: "type" },
] as const;

export type EventCategory = (typeof EVENT_CATEGORY_LIST)[number]["code"];
export type CategoryGroup = "theme" | "type";

export const EVENT_CATEGORIES = EVENT_CATEGORY_LIST.map((c) => c.code) as EventCategory[];
const BY_CODE = new Map(EVENT_CATEGORY_LIST.map((c) => [c.code as string, c]));
const BY_SLUG = new Map(EVENT_CATEGORY_LIST.map((c) => [c.slug as string, c]));

export function isEventCategory(value: string): value is EventCategory {
  return BY_CODE.has(value);
}
export const categoryLabel = (code: string): string => BY_CODE.get(code)?.label ?? code;
export const categorySlug = (code: EventCategory): string => BY_CODE.get(code)!.slug;
export const categoryGroup = (code: EventCategory): CategoryGroup => BY_CODE.get(code)!.group;
export const categoryFromSlug = (slug: string): EventCategory | null => BY_SLUG.get(slug)?.code ?? null;
export const THEME_CATEGORIES = EVENT_CATEGORY_LIST.filter((c) => c.group === "theme").map((c) => c.code) as EventCategory[];
export const TYPE_CATEGORIES = EVENT_CATEGORY_LIST.filter((c) => c.group === "type").map((c) => c.code) as EventCategory[];

/** Opções prontas para os formulários, que não precisam carregar as regras de classificação. */
export const CATEGORY_OPTIONS = {
  themes: EVENT_CATEGORY_LIST.filter((c) => c.group === "theme").map(({ code, slug, label }) => ({ value: code as string, slug: slug as string, label: label as string })),
  types: EVENT_CATEGORY_LIST.filter((c) => c.group === "type").map(({ code, slug, label }) => ({ value: code as string, slug: slug as string, label: label as string })),
};
export type CategoryOption = (typeof CATEGORY_OPTIONS)["themes"][number];

/** Para uma linha curta: até dois assuntos, sem "Tecnologia" quando há um mais específico, e o tipo do encontro. */
export function shortCategories(codes: readonly string[]): EventCategory[] {
  const all = cleanCategories(codes);
  const themes = all.filter((c) => categoryGroup(c) === "theme");
  const specific = themes.some((c) => c === "AI" || c === "SOFTWARE") ? themes.filter((c) => c !== "TECHNOLOGY") : themes;
  return [...specific.slice(0, 2), ...all.filter((c) => categoryGroup(c) === "type").slice(0, 1)];
}

/** Mantém a ordem do catálogo e tira repetidos e valores desconhecidos. */
export function cleanCategories(values: readonly string[]): EventCategory[] {
  const wanted = new Set(values);
  return EVENT_CATEGORIES.filter((c) => wanted.has(c));
}

// ───────────────────────────── Regras ─────────────────────────────

interface Rule {
  /** Expressões que bastam no título, nas etiquetas ou no resumo. Texto normalizado, palavras inteiras. */
  strong: string;
  /** Só contam no título, nas etiquetas e no resumo (na descrição são ruído). */
  titleOnly?: string;
  /** Siglas procuradas no texto original, com maiúsculas ("IA" não é "ia", do verbo ir). */
  raw?: RegExp;
  /** Trechos apagados antes de procurar ("sexta-feira" não é feira). */
  ignore?: RegExp;
}

const LEARNING_NOISE = /\b(machine|deep|reinforcement|federated|transfer|supervised|unsupervised|representation) learning\b/g;

const RULES: Record<EventCategory, Rule> = {
  AI: {
    strong:
      "inteligencia artificial|inteligencias artificiais|artificial intelligence|intelligence artificielle|intelligenza artificiale|kunstliche intelligenz|kuenstliche intelligenz|" +
      "machine learning|aprendizado de maquina|aprendizaje automatico|apprentissage automatique|deep learning|generative ai|gen ai|genai|ia generativa|ia generative|llm|llms|large language models?|" +
      "chatgpt|openai|langchain|agentic|agentic ai|ai agents?|ai engineers?|ai engineering|agentes de ia|mlops|prompt engineering|engenharia de prompt|computer vision|visao computacional|neural networks?|redes neurais|" +
      "processamento de linguagem natural|natural language processing|pytorch|tensorflow|hugging face",
    raw: /(^|[^A-Za-z0-9])(AI|A\.I\.|IA|I\.A\.|KI|GenAI|Ai)(?![A-Za-z0-9])/,
  },
  SOFTWARE: {
    strong:
      "software|softwares|programacao|programming|programmation|programmazione|programacion|programmierung|desenvolvimento (?:web|mobile|de sistemas|de aplicativos|de apps|back end|front end|backend|frontend)|" +
      "desenvolvedor(?:es|as?)?|developers?|developpeu(?:rs?|ses?)|developpement (?:web|logiciel|d applications)|desarrollador(?:es|as?)?|desarrollo (?:web|de software)|sviluppat(?:ore|ori|rici)|sviluppo (?:web|software)|entwickler|softwareentwicklung|programador(?:es|as?)?|programmers?|" +
      "coding|coders?|web development|javascript|typescript|python|java|kotlin|rust|rustlang|golang|php|laravel|symfony|wordpress|wordcamp|drupal|ruby|rails|react|react native|reactjs|angular|vue|vuejs|svelte|node js|nodejs|dotnet|c\\+\\+|c#|elixir|erlang|haskell|scala|clojure|" +
      "devops|devopsdays|devsecops|kubernetes|kubecon|docker|cloud native|cloudnative|open source|opensource|codigo aberto|logiciels? libres?|software livre|frontend|backend|front end|back end|fullstack|full stack|platform engineering|site reliability|" +
      "software testing|test automation|testes de software|quality assurance|hackathons?|hackatons?|hackaton|devfest|gdg|postgresql|postgres|mysql|microservices|microsservicos|low code|no code|nocode|flutter|android|swiftui|webassembly|graphql|api days|apidays|serverless|programe|dev summit",
    raw: /\.NET\b|\biOS\b|\bSRE\b|\bAPIs?\b/,
  },
  TECHNOLOGY: {
    strong:
      "tecnologias?|tecnologic[oa]s?|technology|technologies|technologique|technologisch|technologien?|tech|techs|tecnologie|cyber|cybersecurity|cybersecurite|ciberseguranca|ciberseguridad|cybersicherheit|seguranca da informacao|information security|infosec|bsides|owasp|" +
      "cloud|cloud computing|computacao em nuvem|blockchain|web3|bitcoin|ethereum|criptomoedas?|crypto|iot|internet das coisas|internet of things|robotica|robotics|robotique|robotik|quantum|computacao quantica|informatica|informatique|informatik|numerique|digitalisierung|" +
      "data science|data engineering|data analytics|data engineers?|ciencia de dados|engenharia de dados|analise de dados|analista de dados|big data|bases? de dados|banco de dados|databases?|linux|hardware|semiconductors?|semicondutores|5g|computacao|computing|computer science|gamedev|desenvolvimento de jogos|game development|power bi|power platform|microsoft|aws|azure|google cloud|salesforce|sap",
    raw: /(^|[^A-Za-z0-9])TI(?![A-Za-z0-9])/,
  },
  ENTREPRENEURSHIP: {
    strong:
      "empreended(?:or|ora|ores|oras|orismo)|empreender|empreendimentos? inovadores|entrepreneurs?|entrepreneurship|entrepreneurial|entrepreneuriat|entrepreneures?|entreprendre|emprendimientos?|emprended(?:or|ora|ores|oras)|emprender|imprenditor(?:e|i|ia|iale|iali|ialita)|unternehmer(?:in|innen|tum)?|existenzgrundung|grunder|grunderinnen|" +
      "sebrae|franquias?|franchising|negocio proprio|proprio negocio|abrir (?:um|seu|o seu|meu) negocio|pequenos negocios|micro e pequenas empresas|small business|creation d entreprise|creer son entreprise|createurs? d entreprise|auto entrepreneurs?|micro entreprise|solopreneurs?|indie hackers?|small businesses",
    raw: /(^|[^A-Za-z0-9])MEI(?![A-Za-z0-9])/,
  },
  STARTUPS: {
    strong:
      "startups?|start ups?|scaleups?|scale ups?|founders?|cofounders?|co founders?|fundador(?:es|as?)?|venture capital|venture capitalists?|capital de risco|demo day|pitch (?:day|night|competition|event|deck|contest)|pitch de startups|investidor(?:es)? anjo|angel investors?|pre seed|aceleradoras?|incubadoras?(?: de empresas)?|accelerators?|incubators?|incubateurs?|venture building",
    raw: /(^|[^A-Za-z0-9])VCs?(?![A-Za-z0-9])/,
  },
  INNOVATION: {
    strong:
      "inovacao|inovacoes|inovador(?:es|as?)?|inovar|innovations?|innovative|innovators?|innovacion|innovador(?:es|as?)?|innovazione|innovationen|transformacao digital|digital transformation|transformation numerique|transformacion digital|trasformazione digitale|cidades inteligentes|smart cit(?:y|ies)|futurismo|deep ?tech|design thinking|hackathons?|hackatons?|pesquisa e desenvolvimento",
  },
  BUSINESS: {
    strong:
      "negocios|business|empresarial|empresariais|empresarios?|empresarias?|gestao|gestores|management|managers?|lideranca|lideres|leadership|leaders|liderazgo|administracao|vendas|e commerce|ecommerce|comercio eletronico|comercio exterior|exportacao|b2b|corporate|recursos humanos|human resources|gestao de pessoas|supply chain|logistica|logistics|varejo|retail|product management|product managers?|gestao de produtos?|gestao de projetos|project management|agile|agilidade|scrum|cooperativismo|" +
      "affaires|entreprises|dirigeants?|impresa|imprese|wirtschaft|consultoria|consulting|compliance|estrategia empresarial|business strategy|enterprise",
    raw: /(^|[^A-Za-z0-9])(RH|CEOs?|CTOs?|CFOs?)(?![A-Za-z0-9])/,
  },
  MARKETING: {
    strong:
      "marketing|publicidade|publicitari[oa]s?|propaganda|publicidad|publicite|pubblicita|werbung|advertising|branding|seo|growth hacking|growth marketing|social media|midias? socia(?:l|is)|redes sociais|redes sociales|reseaux sociaux|copywriting|copywriter|trafego pago|influencers?|influenciador(?:es|as)?|creator economy|criador(?:es|as)? de conteudo|content creators?|marketing de conteudo|relacoes publicas|public relations|inbound|comunicacao digital|brand",
  },
  FINANCE: {
    strong:
      "financas|financeir[oa]s?|finances?|financial|finanzas|financier[oa]s?|finanza|finanzen|fintechs?|insurtech|investimentos?|investidor(?:es|as)?|investing|investments?|investors?|investissement|inversion(?:es)?|bolsa de valores|mercado de capitais|capital markets|banking|bancari[oa]s?|contabilidade|contabil|contador(?:es|as)?|accounting|accountants?|comptabilite|auditoria|tributari[oa]s?|imposto de renda|taxes|taxation|seguros|insurance|trading|traders?|educacao financeira|financial literacy|open finance|payments|meios de pagamento|economia|economics|economie",
  },
  DESIGN: {
    strong:
      "design|designers?|desenho industrial|ux|ui|ux ui|user experience|experiencia do usuario|experience utilisateur|usabilidade|usability|user research|figma|tipografia|typography|identidade visual|artes graficas|graphisme|graphiste|grafica|ilustracao|ilustrador(?:es|as?)?|illustration|acessibilidade digital|web accessibility|moda|fashion|interaction design",
    ignore: /\bdesign (patterns?|docs?|review)\b|\b(system|systems|chip|asic|database|domain driven|drug|protein|experimental) design\b/g,
  },
  AUDIOVISUAL: {
    strong:
      "audiovisual|audiovisuais|audiovisuel(?:le)?|cinema|cine|filmes?|films?|filmmakers?|filmmaking|videomakers?|producao de video|video production|edicao de videos?|video editing|fotografias?|fotografic[oa]s?|fotografos?|photography|photographers?|photographie|fotografie|animacao|animation|motion design|documentarios?|documentary|documentaire|roteiristas?|roteiro|screenwriting|screenwriters?|podcasts?|podcasting|podcasters?|televisao|broadcast|broadcasting|vfx|sound design|producao musical|music production|curtas? metragens?|court metrage|locucao",
  },
  ENGINEERING: {
    strong:
      "engenharias?|engenheir[oa]s?|engineering|engineers|ingenieria|ingenier[oa]s?|ingenierie|ingenieurs?|ingegneria|ingegneri|ingenieurwesen|construcao civil|automacao industrial|industrial automation|industria 4 0|industry 4 0|industrie 4 0|manufatura|manufacturing|robotica|robotics|robotique|robotik|energia solar|energias? renovave(?:l|is)|renewable energy|mecatronica|mechatronics|aeroespacial|aerospace|sistemas embarcados|embedded systems|semicondutores|semiconductors?|maker faire|makers?|eletronica|electronics|arduino|bim",
    ignore:
      /\b(software|data|platform|prompt|reliability|site reliability|performance|requirements|social|machine learning|ml|ai|analytics|cloud|chaos|quality|detection|devops|backend|frontend|growth|sales|product|context|developer|forward deployed) engineer(ing|s)?\b|\bengineering (teams?|leaders?|leadership|managers?|management|culture)\b|\bengenharia (de )?(software|dados|prompt|social)\b|\bengenheir[oa]s? de (software|dados)\b/g,
  },
  SCIENCE: {
    strong:
      "ciencias?|sciences?|scientific|scientists?|cientific[oa]s?|cientistas?|scientifiques?|scienz[ae]|scientific[oa]|wissenschaft(?:en|lich)?|pesquisador(?:es|as?)?|researchers?|chercheurs?|fisica|physics|physique|quimica|chemistry|chimie|biologia|biology|biologie|biotech|biotecnologia|biotechnology|bioinformatica|bioinformatics|matematicas?|mathematics|mathematiques|astronomia|astronomy|astronomie|neurociencias?|neuroscience|genetica|genetics|geologia|iniciacao cientifica|divulgacao cientifica|academic research|ciencia aberta|open science",
    ignore: /\b(data|computer|computational|decision|political) sciences?\b|\bciencias? (de|dos) dados\b|\bdata scientists?\b|\bcientistas? de dados\b|\bciencias? da computacao\b|\bscience fiction\b|\bficcao cientifica\b|\bcomputacao cientifica\b|\bciencias? contabeis\b/g,
  },
  EDUCATION: {
    strong:
      "educacao|educacional|educacionais|educador(?:es|as?)?|education|educational|educators?|educacion|educativ[oa]s?|educatif|istruzione|formazione|bildung|weiterbildung|ensino|enseignement|teaching|teachers?|professor(?:es|as)|docentes?|enseignants?|insegnanti|lehrer|pedagogia|pedagogic[oa]s?|pedagogie|aprendizagem|learning|e learning|elearning|edtechs?|formations?|capacitacao|treinamentos?|minicursos?|cursos?|courses?|corsi|bootcamps?|vestibular|vestibulares|enem|bolsas? de estudos?|scholarships?|intercambio|estudar (?:no exterior|fora)|study abroad|etudier a l etranger|alfabetizacao|escolas?|mooc",
    ignore: LEARNING_NOISE,
  },
  CAREER: {
    strong:
      "carreiras?|careers?|carrieres?|carriera|karriere|empregos?|empregabilidade|employability|employment|empleo|empleabilidad|emploi|emplois|primeiro emprego|mercado de trabalho|job market|job fairs?|jobs|jobmesse|job dating|recrutamento|recruiting|recruitment|recrutement|recruteurs?|hiring|reclutamiento|contratacoes|vagas|curriculos?|entrevistas? de emprego|job interviews?|entretien d embauche|linkedin|estagios?|estagiari[oa]s?|internships?|alternance|jovem aprendiz|aprendizes|orientacao profissional|orientation professionnelle|orientacion laboral|mentorias?|mentoring|mentorship|mentorat|bewerbung|arbeitsmarkt|mercato del lavoro|career day|transicao de carreira|reconversion professionnelle|trabalho remoto|remote work",
  },
  WORKSHOP: {
    strong:
      "workshops?|oficinas?|ateliers?|talleres|taller|laboratori(?:o|i) (?:pratico|di)|hands on|mao na massa|maos na massa|masterclass|masterclasses|master class|minicursos?|curso pratico|treinamento pratico|bootcamps?|tutorials?|coding dojo|code ?camp|trainings?|capacitacao pratica|clinic",
    ignore: /\boficinas? mecanicas?\b/g,
  },
  CONFERENCE: {
    strong:
      "congressos?|conferencias?|palestras?|ciclos? de palestras|conferences?|conferenze|congresos?|congresso nazionale|congres|convegno|convegni|konferenz(?:en)?|kongress|tagung|summits?|simposios?|symposium|symposia|seminarios?|seminars?|seminaires?|forum|foro|colloques?|coloquios?|colloquium|convencao|convention|jornadas?|semana (?:da|de|do|nacional|academica|tecnologica)|encontro (?:nacional|internacional|estadual|regional|brasileiro)|devfest|devopsdays|bsides|wordcamp|rencontres nationales",
    titleOnly: "[a-z0-9]{2,}conf|conf|[a-z0-9]{2,}con|[a-z]{3,}days",
    ignore: /\b(silicon|falcon|beacon|icon|lexicon|bacon|recon|con|holidays|sundays|mondays|fridays|saturdays|birthdays)\b/g,
  },
  TRADE_FAIR: {
    strong:
      "feiras?|trade fairs?|trade shows?|tradeshows?|expo|expos|messe|fachmesse|salon (?:professionnel|de l emploi|de l etudiant|des entrepreneurs|du travail|international|virtuel)|salons? professionnels?|salon|fiera|fiere|ferias? (?:de|del|internacional|profesional)|exhibitors|expositores|rodada de negocios|career fairs?|job fairs?|jobmesse|forum de l emploi",
    ignore: /\b(segunda|terca|quarta|quinta|sexta) feiras?\b|\bfeira de santana\b|\bfeira (livre|nova|grande)\b|\bsalon de (the|coiffure|beaute)\b/g,
  },
  UNIVERSITY: {
    strong: "",
    titleOnly:
      "universitari[oa]s?|universidades?|university|universities|universites?|universita|universitat|universitaires?|universidad(?:es)?|campus|faculdades?|estudantes?|students?|studierende|etudiants?|etudiantes?|studenti|estudiantes?|calour[oa]s?|academic[oa]s?|iniciacao cientifica|vestibular|graduacao|pos graduacao|mestrado|doutorado|phd|hochschule|portes ouvertes|open day|semana (?:academica|da computacao|de engenharia)|interuniversitari[oa]",
  },
  NETWORKING: {
    strong: "",
    titleOnly:
      "networking|network night|meetups?|meet ups?|happy hour|mixers?|afterworks?|after work|apero|aperitivo|reseautage|stammtisch|social (?:night|drinks|event|gathering)|community (?:night|gathering|dinner|meetup)|brunch|breakfast|coffee (?:chat|meetup|morning)|cafe com|encontro (?:de|da|das|dos) (?:comunidade|mulheres|empreendedores|empreendedoras|desenvolvedores|profissionais)|cowork(?:ing)?|co working|speed (?:networking|dating professionnel)|dinner|drinks",
  },
};

interface CompiledRule {
  strong: RegExp | null;
  titleOnly: RegExp | null;
  raw: RegExp | null;
  ignore: RegExp | null;
}

const COMPILED = new Map<EventCategory, CompiledRule>(
  (Object.entries(RULES) as [EventCategory, Rule][]).map(([code, rule]) => [
    code,
    {
      strong: rule.strong ? new RegExp(` (?:${rule.strong})(?= )`, "g") : null,
      titleOnly: rule.titleOnly ? new RegExp(` (?:${rule.titleOnly})(?= )`, "g") : null,
      raw: rule.raw ?? null,
      ignore: rule.ignore ?? null,
    },
  ]),
);

/** Assuntos que implicam outros: IA e software são tecnologia; startup é empreendedorismo. */
const PARENTS: Partial<Record<EventCategory, EventCategory[]>> = {
  AI: ["TECHNOLOGY"],
  SOFTWARE: ["TECHNOLOGY"],
  STARTUPS: ["ENTREPRENEURSHIP"],
};

/** Quantas expressões diferentes da regra aparecem no texto (já normalizado e com espaços nas pontas). */
function distinctHits(re: RegExp | null, text: string): number {
  if (!re) return 0;
  const found = new Set<string>();
  for (const m of text.matchAll(re)) found.add(m[0].trim());
  return found.size;
}

export interface ClassifyInput {
  title: string;
  summary?: string | null;
  description?: string | null;
  organizer?: string | null;
  tags?: readonly string[];
  /** Categorias garantidas pela fonte. */
  hints?: readonly EventCategory[];
}

/**
 * Categorias de um evento. No título, no resumo e nas etiquetas, uma expressão basta; na descrição, é
 * preciso que apareçam duas diferentes: "haverá networking e café" não faz de tudo um encontro de networking.
 */
export function classifyEvent(input: ClassifyInput): EventCategory[] {
  const headRaw = [input.title, input.summary ?? "", ...(input.tags ?? []).map((t) => t.replace(/[-_]+/g, " "))].join(" · ");
  const bodyRaw = (input.description ?? "").slice(0, 3000);
  const head = ` ${normalizeText(headRaw)} `;
  const body = ` ${normalizeText(bodyRaw)} `;
  const organizer = ` ${normalizeText(input.organizer)} `;

  const out = new Set<EventCategory>(input.hints ?? []);
  for (const code of EVENT_CATEGORIES) {
    const rule = COMPILED.get(code)!;
    const clean = (text: string) => (rule.ignore ? text.replace(rule.ignore, " ") : text).replace(/ {2,}/g, " ");
    const [h, b] = [clean(head), clean(body)];
    if (distinctHits(rule.strong, h) + distinctHits(rule.titleOnly, h) > 0 || rule.raw?.test(headRaw)) {
      out.add(code);
      continue;
    }
    // Quem organiza também diz o tipo: um evento de uma universidade ou de uma incubadora.
    if (code === "UNIVERSITY" && distinctHits(rule.titleOnly, organizer) > 0) {
      out.add(code);
      continue;
    }
    const inBody = distinctHits(rule.strong, b) + (rule.raw?.test(bodyRaw) ? 1 : 0);
    if (inBody >= 2) out.add(code);
  }
  for (const code of [...out]) for (const parent of PARENTS[code] ?? []) out.add(parent);
  return cleanCategories([...out]);
}
