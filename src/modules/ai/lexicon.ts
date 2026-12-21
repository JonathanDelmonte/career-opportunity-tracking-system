/**
 * Termos verificáveis (tecnologias, ferramentas, certificações, métodos) e como reconhecê-los num
 * texto. É a base do verificador de fidelidade: se um desses termos aparece no que a IA escreveu e
 * não aparece no perfil, a frase é retirada. Grafias equivalentes ("Node", "Node.js", "NodeJS")
 * contam como o mesmo termo. Palavras comuns que também são nomes de tecnologia ("Go", "Next",
 * "Spring") só entram nas formas inequívocas ("Golang", "Next.js", "Spring Boot"); outras ("React",
 * "Excel", "Notion") só contam no texto gerado quando escritas com a capitalização exata.
 */

/** Cada linha: a forma canônica seguida das variações. */
const GROUPS: string[][] = [
  // Linguagens
  ["JavaScript", "JS", "ECMAScript"],
  ["TypeScript", "TS"],
  ["Python"],
  ["Java"],
  ["Kotlin"],
  ["C#", "CSharp", "C Sharp"],
  ["C++", "CPP"],
  ["Golang"],
  ["Rust"],
  ["Swift"],
  ["PHP"],
  ["Ruby on Rails", "Rails"],
  ["Ruby"],
  ["Elixir"],
  ["Haskell"],
  ["Perl"],
  ["Dart"],
  ["Objective-C"],
  ["MATLAB"],
  ["VBA"],
  ["Visual Basic", "VB.NET"],
  ["COBOL"],
  ["Delphi"],
  ["Shell Script", "Bash"],
  ["PowerShell"],
  ["SQL"],
  ["PL/SQL"],
  ["T-SQL"],
  ["GraphQL"],
  ["HTML", "HTML5"],
  ["CSS", "CSS3"],
  ["Sass", "SCSS"],
  ["Solidity"],
  // Front-end e mobile
  ["React", "React.js", "ReactJS"],
  ["React Native"],
  ["Next.js", "NextJS"],
  ["Gatsby"],
  ["Vue", "Vue.js", "VueJS"],
  ["Nuxt", "Nuxt.js"],
  ["Angular", "AngularJS"],
  ["Svelte", "SvelteKit"],
  ["Ember.js"],
  ["jQuery"],
  ["Redux"],
  ["Zustand"],
  ["RxJS"],
  ["Tailwind", "Tailwind CSS", "TailwindCSS"],
  ["Bootstrap"],
  ["Material UI", "MUI"],
  ["Chakra UI"],
  ["styled-components"],
  ["Webpack"],
  ["Vite"],
  ["Babel"],
  ["Storybook"],
  ["Flutter"],
  ["SwiftUI"],
  ["Jetpack Compose"],
  ["Ionic"],
  ["Xamarin"],
  ["Android"],
  ["iOS"],
  ["WordPress"],
  ["Shopify"],
  ["Wix"],
  ["Webflow"],
  ["Figma"],
  ["Adobe XD"],
  ["Photoshop", "Adobe Photoshop"],
  ["Illustrator", "Adobe Illustrator"],
  ["Premiere", "Adobe Premiere"],
  ["After Effects"],
  ["InDesign"],
  ["Canva"],
  ["Blender"],
  ["Unity"],
  ["Unreal Engine", "Unreal"],
  ["Godot"],
  // Back-end
  ["Node.js", "Node", "NodeJS"],
  ["Express.js", "ExpressJS"],
  ["NestJS", "Nest.js"],
  ["Fastify"],
  ["Deno"],
  ["Django"],
  ["Flask"],
  ["FastAPI"],
  ["Spring Boot", "Spring Framework"],
  ["Hibernate"],
  ["Quarkus"],
  [".NET", "dotnet", ".NET Core", "ASP.NET"],
  ["Entity Framework"],
  ["Laravel"],
  ["Symfony"],
  ["CodeIgniter"],
  ["gRPC"],
  ["REST", "RESTful", "API REST", "REST API"],
  ["SOAP"],
  ["WebSocket", "WebSockets"],
  ["Microservices", "Microsserviços", "Microserviços"],
  ["Prisma"],
  ["Sequelize"],
  ["TypeORM"],
  ["Drizzle"],
  ["Mongoose"],
  // Dados e bancos
  ["PostgreSQL", "Postgres"],
  ["MySQL"],
  ["MariaDB"],
  ["SQLite"],
  ["SQL Server", "MSSQL"],
  ["Oracle Database", "Oracle DB"],
  ["MongoDB", "Mongo"],
  ["Redis"],
  ["Elasticsearch", "OpenSearch"],
  ["Cassandra"],
  ["DynamoDB"],
  ["Firebase", "Firestore"],
  ["Supabase"],
  ["Neo4j"],
  ["Snowflake"],
  ["BigQuery"],
  ["Redshift"],
  ["Databricks"],
  ["Apache Spark", "PySpark"],
  ["Hadoop"],
  ["Kafka", "Apache Kafka"],
  ["RabbitMQ"],
  ["Airflow", "Apache Airflow"],
  ["dbt"],
  ["Pandas"],
  ["NumPy"],
  ["SciPy"],
  ["scikit-learn", "sklearn"],
  ["TensorFlow"],
  ["PyTorch"],
  ["Keras"],
  ["Hugging Face"],
  ["LangChain"],
  ["OpenCV"],
  ["Jupyter"],
  ["R Studio", "RStudio"],
  ["Power BI", "PowerBI"],
  ["Tableau"],
  ["Looker"],
  ["Metabase"],
  ["Qlik", "QlikView", "Qlik Sense"],
  ["Excel", "Microsoft Excel"],
  ["Google Sheets", "Planilhas Google"],
  ["Machine Learning", "Aprendizado de Máquina"],
  ["Deep Learning"],
  ["NLP", "Processamento de Linguagem Natural"],
  ["Computer Vision", "Visão Computacional"],
  ["ETL"],
  ["Data Warehouse"],
  // Nuvem e DevOps
  ["AWS", "Amazon Web Services"],
  ["Azure", "Microsoft Azure"],
  ["GCP", "Google Cloud", "Google Cloud Platform"],
  ["Oracle Cloud"],
  ["Heroku"],
  ["Vercel"],
  ["Netlify"],
  ["DigitalOcean"],
  ["Cloudflare"],
  ["Docker"],
  ["Kubernetes", "K8s"],
  ["Helm"],
  ["OpenShift"],
  ["Terraform"],
  ["Ansible"],
  ["Puppet"],
  ["Jenkins"],
  ["GitHub Actions"],
  ["GitLab CI", "GitLab CI/CD"],
  ["CircleCI"],
  ["Azure DevOps"],
  ["CI/CD", "CI / CD", "Integração Contínua", "Continuous Integration"],
  ["Nginx"],
  ["Apache HTTP Server"],
  ["Linux"],
  ["Ubuntu"],
  ["Windows Server"],
  ["Prometheus"],
  ["Grafana"],
  ["Datadog"],
  ["New Relic"],
  ["Sentry"],
  ["AWS Lambda"],
  ["EC2"],
  ["S3", "Amazon S3"],
  ["Serverless"],
  ["Git"],
  ["GitHub"],
  ["GitLab"],
  ["Bitbucket"],
  ["SVN", "Subversion"],
  // Qualidade e testes
  ["Jest"],
  ["Vitest"],
  ["Mocha"],
  ["Cypress"],
  ["Playwright"],
  ["Selenium"],
  ["JUnit"],
  ["pytest"],
  ["Testing Library"],
  ["TDD", "Test-Driven Development"],
  ["BDD"],
  ["SonarQube"],
  ["Postman"],
  ["Insomnia"],
  ["Swagger", "OpenAPI"],
  // Métodos e gestão
  ["Scrum"],
  ["Kanban"],
  ["Agile", "Metodologias ágeis", "Metodologia ágil", "Métodos ágeis"],
  ["SAFe"],
  ["Lean"],
  ["Six Sigma", "Seis Sigma"],
  ["ITIL"],
  ["PMBOK"],
  ["OKR", "OKRs"],
  ["Jira"],
  ["Confluence"],
  ["Trello"],
  ["Asana"],
  ["Notion"],
  ["Miro"],
  ["Slack"],
  ["Microsoft Teams"],
  ["UX", "User Experience"],
  ["UI Design"],
  ["SEO"],
  ["Google Analytics"],
  ["Google Ads"],
  ["Meta Ads", "Facebook Ads"],
  ["Hubspot", "HubSpot"],
  ["Salesforce"],
  ["SAP"],
  ["TOTVS", "Protheus"],
  ["Oracle EBS"],
  ["Pacote Office", "Microsoft Office", "MS Office"],
  ["Microsoft Word"],
  ["PowerPoint", "Microsoft PowerPoint"],
  ["Microsoft Outlook"],
  ["AutoCAD"],
  ["SolidWorks"],
  ["Revit"],
  ["SketchUp"],
  ["LGPD"],
  ["GDPR"],
  ["ISO 27001"],
  ["ISO 9001"],
  // Segurança e redes
  ["OWASP"],
  ["Pentest", "Penetration Testing", "Teste de Intrusão"],
  ["SIEM"],
  ["Wireshark"],
  ["Cisco"],
  ["TCP/IP"],
  ["OAuth", "OAuth2", "OAuth 2.0"],
  ["JWT"],
  ["Keycloak"],
  // Certificações e exames
  ["AWS Certified", "AWS Cloud Practitioner", "AWS Solutions Architect", "AWS Developer Associate"],
  ["AZ-900", "Azure Fundamentals"],
  ["AZ-104"],
  ["AZ-204"],
  ["Google Cloud Certified", "Associate Cloud Engineer"],
  ["CKA", "Certified Kubernetes Administrator"],
  ["CKAD"],
  ["CCNA"],
  ["CompTIA", "Security+", "Network+", "A+ certification"],
  ["CISSP"],
  ["CEH"],
  ["OSCP"],
  ["PMP"],
  ["CAPM"],
  ["PSM I", "Professional Scrum Master"],
  ["Certified ScrumMaster", "Certified Scrum Master"],
  ["PSPO"],
  ["ITIL Foundation"],
  ["CPA-10"],
  ["CPA-20"],
  ["CFA"],
  ["Oracle Certified", "OCA", "OCP"],
  ["LPI", "LPIC"],
  ["RHCSA"],
  ["TOEFL"],
  ["IELTS"],
  ["TOEIC"],
  ["DELE"],
  ["DELF", "DALF"],
  ["CELI", "CILS", "PLIDA"],
  ["Cambridge English", "FCE", "CAE", "CPE"],
  ["Goethe-Zertifikat", "TestDaF"],
  ["Celpe-Bras"],
];

/**
 * Grafias que também são palavras comuns ("react", "excel", "notion", "vite" em francês, "prisma"
 * em português): no texto gerado só contam escritas exatamente assim, com a mesma capitalização.
 * No perfil, que é a fonte da verdade, qualquer capitalização vale.
 */
const CASE_SENSITIVE = new Set([
  "React", "Vue", "Excel", "Notion", "Slack", "Miro", "Unity", "Lean", "Agile", "REST", "SAFe", "Node", "Dart", "Ruby", "Elixir",
  "Angular", "Flask", "Helm", "Kafka", "Java", "Bootstrap", "Jest", "Mocha", "Cypress", "Playwright", "Postman", "Insomnia",
  "Swagger", "Prisma", "Drizzle", "Vite", "Babel", "Storybook", "Zustand", "Gatsby", "Ionic", "Blender", "Unreal", "Premiere",
  "Illustrator", "Hibernate", "Snowflake", "Looker", "Tableau", "Cassandra", "Pandas", "Airflow", "Puppet", "Jenkins", "Prometheus",
  "Sentry", "Confluence", "Asana", "Rails", "Rust", "Swift", "Delphi", "Android",
]);

export interface TermDef {
  /** Chave canônica (forma canônica normalizada). */
  key: string;
  canonical: string;
  variants: string[];
  /** Todas as grafias, sem diferenciar maiúsculas (para conferir o perfil). */
  loose: RegExp;
  /** Grafias inequívocas, sem diferenciar maiúsculas (texto gerado). */
  strict: RegExp | null;
  /** Grafias ambíguas, só com a capitalização exata (texto gerado). */
  strictCase: RegExp | null;
}

export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Padrão que acha a variação como palavra inteira, inclusive com símbolos ("C++", ".NET", "CI/CD"). */
function variantSource(v: string): string {
  const body = escapeRegExp(v).replace(/\s+/g, "[\\s-]+");
  return `(?<![\\p{L}\\p{N}+#.])${body}(?![\\p{L}\\p{N}+#]|\\.[\\p{L}\\p{N}])`;
}

function alternation(variants: string[], normalize: boolean, flags: string): RegExp | null {
  if (!variants.length) return null;
  return new RegExp(variants.map((v) => variantSource(normalize ? normalizeText(v) : v)).join("|"), flags);
}

function makeTerm(canonical: string, variants: string[]): TermDef {
  const all = [...new Set([canonical, ...variants])].sort((a, b) => b.length - a.length);
  const ambiguous = all.filter((v) => CASE_SENSITIVE.has(v));
  const clear = all.filter((v) => !CASE_SENSITIVE.has(v));
  return {
    key: normalizeText(canonical),
    canonical,
    variants: all,
    loose: alternation(all, true, "u")!,
    strict: alternation(clear, true, "u"),
    strictCase: alternation(ambiguous, false, "u"),
  };
}

export const DICTIONARY: TermDef[] = GROUPS.map(([canonical, ...variants]) => makeTerm(canonical!, variants));

/** Termo avulso (de um requisito da vaga, por exemplo): o do dicionário, se for um deles. */
export function adHocTerm(raw: string): TermDef | null {
  const t = raw.trim();
  if (t.length < 2 || t.length > 60) return null;
  const n = normalizeText(t);
  const known = DICTIONARY.find((d) => d.variants.some((v) => normalizeText(v) === n));
  if (known) return known;
  return makeTerm(t, []);
}

/**
 * O texto menciona o termo? `generated` = texto escrito pela IA (grafias ambíguas só com a
 * capitalização exata); senão, texto do perfil (qualquer capitalização).
 */
export function mentions(text: string, term: TermDef, generated = false): boolean {
  const norm = normalizeText(text);
  if (!generated) return term.loose.test(norm);
  return Boolean(term.strict?.test(norm) || term.strictCase?.test(text));
}

/** Termos (do dicionário ou da lista dada) que aparecem no texto. */
export function findTerms(text: string, terms: TermDef[] = DICTIONARY, generated = false): TermDef[] {
  return terms.filter((t) => mentions(text, t, generated));
}

/** Números citados ("30%", "2", "1.500"), normalizados para comparação. */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![\p{L}\d])(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(\s?%)?/gu)) {
    const raw = m[1]!.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
    out.push(`${Number(raw)}${m[2] ? "%" : ""}`);
  }
  return out;
}

// ── Senioridade ──

export const SENIORITY_WORDS: Record<string, string[]> = {
  intern: ["estagiario", "estagiaria", "estagio", "intern", "internship", "praktikant", "praktikantin", "praktikum", "stagista", "tirocinante", "becario", "becaria", "stagiaire"],
  apprentice: ["aprendiz", "jovem aprendiz", "apprentice", "apprenticeship", "apprendista", "azubi", "auszubildende", "auszubildender"],
  trainee: ["trainee"],
  junior: ["junior", "jr"],
  mid: ["pleno", "mid-level", "mid level", "semi-senior", "semissenior"],
  senior: ["senior", "sr"],
  lead: ["lider", "lead", "tech lead", "principal", "staff engineer", "head"],
  manager: ["gerente", "manager", "coordenador", "coordenadora", "coordinator", "diretor", "diretora", "director", "supervisor", "supervisora"],
  specialist: ["especialista", "specialist", "expert"],
};

/** Níveis modestos: nunca são exagero. */
export const MODEST_LEVELS = new Set(["intern", "apprentice", "trainee", "junior"]);

const SENIORITY_PATTERNS = Object.entries(SENIORITY_WORDS).map(
  ([level, words]) => [level, new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map((w) => escapeRegExp(w).replace(/\s+/g, "[\\s-]+")).join("|")})(?![\\p{L}\\p{N}])`, "u")] as const,
);

export function seniorityLevels(text: string): Set<string> {
  const norm = normalizeText(text);
  return new Set(SENIORITY_PATTERNS.filter(([, re]) => re.test(norm)).map(([level]) => level));
}

// ── Idiomas ──

// Inclui as formas femininas ("língua inglesa", "cidadania italiana"): citar a cidadania não afirma
// o idioma, mas "cidadania italiana e fluência no idioma" afirma, e é conferido.
const LANGUAGE_NAMES: Record<string, string[]> = {
  en: ["ingles", "inglesa", "english", "englisch", "inglese"],
  es: ["espanhol", "espanhola", "spanish", "espanol", "espanola", "castelhano", "spanisch", "spagnolo"],
  it: ["italiano", "italiana", "italian", "italienisch"],
  fr: ["frances", "francesa", "french", "francais", "franzosisch", "francese"],
  de: ["alemao", "alema", "german", "deutsch", "tedesco", "aleman", "alemana"],
  pt: ["portugues", "portuguesa", "portuguese", "portugiesisch", "portoghese"],
  ja: ["japones", "japonesa", "japanese"],
  zh: ["mandarim", "chines", "chinesa", "chinese", "mandarin"],
  nl: ["holandes", "holandesa", "neerlandes", "dutch"],
  ru: ["russo", "russa", "russian"],
  ko: ["coreano", "coreana", "korean"],
  ar: ["arabe", "arabic"],
};

/** Palavras que afirmam um nível alto de idioma, com o nível mínimo do perfil que as sustenta. */
const LEVEL_CLAIMS: [RegExp, number][] = [
  [/(?<![\p{L}])(nativo|nativa|native|lingua materna|mother tongue|bilingue|bilingual)(?![\p{L}])/u, 7],
  [/(?<![\p{L}])(fluente|fluencia|fluent|fluency|fluently|proficiente|proficient|proficiency|c1|c2)(?![\p{L}])/u, 5],
  [/(?<![\p{L}])(avancado|avancada|advanced|b2)(?![\p{L}])/u, 4],
  [/(?<![\p{L}])(intermediario|intermediaria|intermediate|b1)(?![\p{L}])/u, 3],
];

export const LEVEL_RANK: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, NATIVE: 7 };

/** Idiomas citados numa frase com o nível que a frase afirma (0 = só cita o idioma). */
export function languageClaims(sentence: string): { code: string; claimed: number }[] {
  const norm = normalizeText(sentence);
  const out: { code: string; claimed: number }[] = [];
  for (const [code, names] of Object.entries(LANGUAGE_NAMES)) {
    if (!names.some((n) => new RegExp(`(?<![\\p{L}])${n}(?![\\p{L}])`, "u").test(norm))) continue;
    const claimed = LEVEL_CLAIMS.find(([re]) => re.test(norm))?.[1] ?? 0;
    out.push({ code, claimed });
  }
  return out;
}

/** Afirmações de domínio ("experiência em", "domínio de", "avançado") numa frase. */
const MASTERY = /(?<![\p{L}])(dominio|domino|dominar|experiencia|experiente|experienced|experience|proficien\w*|avancad\w*|advanced|solid[oa]s?|solid|expert|especialista|profundo|profunda|deep|strong|extensive|extens[oa]|mastery|skilled|anos de|years of|forte|fortes|amplo|ampla|conhecimentos? (?:solidos?|avancados?))(?![\p{L}])/u;
const LEARNING = /(?<![\p{L}])(aprend\w*|estud\w*|em desenvolvimento|em formacao|cursando|curso de|learning|studying|currently (?:learning|studying)|introdutori\w*|basic\w*|basico|nocoes|nocao|iniciante|beginner|familiaridade|familiar)(?![\p{L}])/u;

export function claimsMastery(sentence: string): boolean {
  const norm = normalizeText(sentence);
  return MASTERY.test(norm) && !LEARNING.test(norm);
}

/** Separa um texto em frases (pontuação final ou quebra de linha). */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+(?=[\p{Lu}\d"“(])|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}
