import type { TechGroup } from "./indicators";

/**
 * Tecnologias contadas nas vagas, com o mesmo nome em todas as fontes. Palavras que também são comuns
 * ("Swift", "React", "Rust") só contam escritas com a inicial maiúscula.
 */

interface Technology {
  name: string;
  group: TechGroup;
  /** Grafias aceitas em qualquer capitalização. */
  any: readonly string[];
  /** Grafias que só contam escritas exatamente assim. */
  exact: readonly string[];
}

const tech = (group: TechGroup, name: string, any: readonly string[] = [name], exact: readonly string[] = []): Technology => ({ name, group, any, exact });

export const TECHNOLOGIES: readonly Technology[] = [
  tech("language", "JavaScript", ["javascript", "ecmascript"], ["JS"]),
  tech("language", "TypeScript"),
  tech("language", "Python"),
  tech("language", "Java"),
  tech("language", "C#", ["c#", "csharp"]),
  tech("language", "C++", ["c++", "cpp"]),
  tech("language", "Go", ["golang"]),
  tech("language", "Rust", [], ["Rust"]),
  tech("language", "PHP"),
  tech("language", "Ruby", [], ["Ruby"]),
  tech("language", "Kotlin"),
  tech("language", "Swift", ["swiftui"], ["Swift"]),
  tech("language", "Scala", [], ["Scala"]),
  tech("language", "Dart", [], ["Dart"]),
  tech("language", "R", ["rstudio"]),
  tech("language", "SQL"),
  tech("language", "HTML/CSS", ["html", "html5", "css", "css3"]),
  tech("language", "Bash/Shell", ["bash", "shell script", "shell scripting", "shell scripts"]),
  tech("language", "PowerShell"),
  tech("framework", "React", ["react.js", "reactjs", "react js"], ["React"]),
  tech("framework", "React Native"),
  tech("framework", "Next.js", ["next.js", "nextjs"]),
  tech("framework", "Angular", ["angularjs", "angular.js"], ["Angular"]),
  tech("framework", "Vue.js", ["vue.js", "vuejs", "vue js"], ["Vue"]),
  tech("framework", "Svelte", ["sveltekit"], ["Svelte"]),
  tech("framework", "Node.js", ["node.js", "nodejs", "node js"], ["Node"]),
  tech("framework", "Express", ["express.js", "expressjs"]),
  tech("framework", "NestJS", ["nestjs", "nest.js"]),
  tech("framework", ".NET", [".net", ".net core", "dotnet", "asp.net", "asp.net core", ".net framework"]),
  tech("framework", "Spring Boot", ["spring boot", "springboot", "spring framework", "spring mvc", "spring cloud"]),
  tech("framework", "Django"),
  tech("framework", "Flask", [], ["Flask"]),
  tech("framework", "FastAPI"),
  tech("framework", "Laravel"),
  tech("framework", "Symfony"),
  tech("framework", "Ruby on Rails", ["ruby on rails"], ["Rails"]),
  tech("framework", "Flutter", [], ["Flutter"]),
  tech("framework", "jQuery"),
  tech("framework", "WordPress"),
  tech("database", "PostgreSQL", ["postgresql", "postgres", "postgre"]),
  tech("database", "MySQL"),
  tech("database", "MariaDB"),
  tech("database", "SQL Server", ["sql server", "microsoft sql server", "mssql", "ms sql"]),
  tech("database", "Oracle", ["oracle database", "oracle db", "pl sql", "plsql"]),
  tech("database", "SQLite"),
  tech("database", "MongoDB", ["mongodb", "mongo db"]),
  tech("database", "Redis"),
  tech("database", "Elasticsearch", ["elasticsearch", "elastic search", "opensearch"]),
  tech("database", "Cassandra", [], ["Cassandra"]),
  tech("database", "DynamoDB", ["dynamodb", "dynamo db"]),
  tech("database", "BigQuery", ["bigquery", "big query"]),
  tech("database", "Snowflake", [], ["Snowflake"]),
  tech("database", "Redshift"),
  tech("database", "Supabase"),
  tech("database", "Firebase", ["firebase", "firestore"]),
  tech("cloud", "AWS", ["aws", "amazon web services"]),
  tech("cloud", "Azure", ["azure", "microsoft azure"]),
  tech("cloud", "Google Cloud", ["google cloud", "google cloud platform", "gcp"]),
  tech("cloud", "Docker"),
  tech("cloud", "Kubernetes", ["kubernetes", "k8s"]),
  tech("cloud", "Terraform"),
  tech("cloud", "Ansible"),
  tech("cloud", "Jenkins"),
  tech("cloud", "CI/CD", ["ci cd", "cicd"]),
  tech("cloud", "Git"),
  tech("cloud", "Linux"),
  tech("cloud", "Prometheus", [], ["Prometheus"]),
  tech("cloud", "Grafana"),
  tech("cloud", "Datadog"),
  tech("cloud", "Cloudflare"),
  tech("data", "Pandas"),
  tech("data", "PyTorch"),
  tech("data", "TensorFlow"),
  tech("data", "scikit-learn", ["scikit learn", "sklearn"]),
  tech("data", "Spark", ["apache spark", "pyspark"], ["Spark"]),
  tech("data", "Kafka", ["apache kafka", "kafka"]),
  tech("data", "Airflow", ["apache airflow", "airflow"]),
  tech("data", "dbt", ["dbt"]),
  tech("data", "Databricks"),
  tech("data", "Power BI", ["power bi", "powerbi"]),
  tech("data", "Tableau", [], ["Tableau"]),
  tech("data", "Excel", ["microsoft excel", "ms excel"], ["Excel"]),
];

const GROUP_OF = new Map(TECHNOLOGIES.map((t) => [t.name, t.group]));
export const technologyGroup = (name: string): TechGroup | undefined => GROUP_OF.get(name);

const ANY = new Map(TECHNOLOGIES.flatMap((t) => t.any.map((alias) => [alias.toLowerCase(), t.name] as const)));
const EXACT = new Map(TECHNOLOGIES.flatMap((t) => t.exact.map((alias) => [alias, t.name] as const)));
/** Palavras da grafia mais longa ("google cloud platform"). */
const LONGEST = 3;

/** "Go" e "R" são curtos demais: só contam numa lista de tecnologias ("Python, Go e Java", "SQL/R"). */
const BEFORE = String.raw`(?:[,/(•·|]\s*|(?<![\p{L}])(?:and|or|und|oder|ou|et|y|o|e|in|with|em|com|en|mit)\s)`;
const AFTER = String.raw`(?=\s*[,/);|]|\.?\s*(?:$|\n)|\s(?:and|or|und|oder|ou|et|y|o|e)(?![\p{L}]))`;
const SHORT: [string, RegExp][] = [
  ["Go", new RegExp(`${BEFORE}Go${AFTER}`, "mu")],
  ["R", new RegExp(`${BEFORE}R${AFTER}`, "mu")],
];

/** Tecnologias citadas num texto, cada uma uma vez. Vale a grafia mais longa: "React Native" não conta como React. */
export function technologiesIn(text: string): string[] {
  const words: string[] = [];
  for (const raw of text.split(/[^\p{L}\p{N}+#.]+/u)) {
    const word = raw.replace(/\.+$/, "");
    if (!word) continue;
    // "Python.Experience": frases coladas. Nomes com ponto ("Node.js") ficam inteiros.
    if (word.includes(".") && !ANY.has(word.toLowerCase())) words.push(...word.split(".").filter(Boolean));
    else words.push(word);
  }
  const found = new Set<string>();
  for (let i = 0; i < words.length; ) {
    let used = 1;
    for (let size = Math.min(LONGEST, words.length - i); size > 0; size--) {
      const phrase = words.slice(i, i + size).join(" ");
      const name = ANY.get(phrase.toLowerCase()) ?? EXACT.get(phrase);
      if (!name) continue;
      found.add(name);
      used = size;
      break;
    }
    i += used;
  }
  for (const [name, pattern] of SHORT) if (!found.has(name) && pattern.test(text)) found.add(name);
  return [...found];
}

/** Nomes usados pelas pesquisas e pelo O*NET. Null: genérico demais para mostrar. */
const SOURCE_NAMES: Record<string, string | null> = {
  Other: null,
  "JavaScript framework software": null,
  "Web application software": null,
  "Firewall software": "Firewall",
  "Enterprise application integration EAI software": "Integração de sistemas (EAI)",
  "Bash/Shell (all shells)": "Bash/Shell",
  Bash: "Bash/Shell",
  "Cascading style sheets CSS": "HTML/CSS",
  "Hypertext markup language HTML": "HTML/CSS",
  "Visual Basic (.Net)": "Visual Basic",
  // A pesquisa separa as versões que as vagas misturam.
  "ASP.NET": "ASP.NET",
  "ASP.NET Core": "ASP.NET Core",
  AngularJS: "AngularJS",
  SvelteKit: "SvelteKit",
  "Amazon Web Services (AWS)": "AWS",
  "Amazon Web Services AWS software": "AWS",
  "Microsoft Azure software": "Azure",
  "Microsoft Azure DevOps Services": "Azure DevOps",
  "Docker / Docker Compose": "Docker",
  Dynamodb: "DynamoDB",
  Clickhouse: "ClickHouse",
  Neo4J: "Neo4j",
  "IBM DB2": "Db2",
  "IBM Terraform": "Terraform",
  "Oracle Java": "Java",
  "Google Angular": "Angular",
  "Atlassian JIRA": "Jira",
  "Atlassian Confluence": "Confluence",
  "Jenkins CI": "Jenkins",
  "RESTful API": "API REST",
  "Structured query language SQL": "SQL",
  "JavaScript Object Notation JSON": "JSON",
  "React Redux": "Redux",
  "Splunk Enterprise": "Splunk",
  "Apache JMeter": "JMeter",
  "Apple iOS": "iOS",
  "Apple macOS": "macOS",
  UNIX: "Unix",
  pandas: "Pandas",
  "Scikit-learn": "scikit-learn",
  "Red Hat Enterprise Linux": "Red Hat Linux",
  "PCI Express PCIe": "PCIe",
  "Simulation program with integrated circuit emphasis SPICE": "SPICE",
  "The MathWorks MATLAB": "MATLAB",
  "Tool command language Tcl": "Tcl",
  "Very high speed integrated circuit VHSIC hardware description language VHDL simulation software": "VHDL",
};

export function technologyFromSource(raw: string): string | null {
  if (raw in SOURCE_NAMES) return SOURCE_NAMES[raw]!;
  const known = ANY.get(raw.toLowerCase()) ?? EXACT.get(raw);
  // "Microsoft Playwright" → "Playwright", mas o Teams e o Office ficam com o nome por que são conhecidos.
  return known ?? raw.replace(/ software$/, "").replace(/^Microsoft (?!Office|Teams|Access|Windows$)/, "");
}
