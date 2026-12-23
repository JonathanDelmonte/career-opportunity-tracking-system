/** Indicadores que o Farol guarda: nome, unidade e o que cada número quer dizer. */

export type IndicatorUnit =
  | "percent"
  /** Diferença em relação a um ano antes, em %. */
  | "change"
  | "index"
  | "count"
  /** Moeda local por ano, por mês ou por hora. */
  | "year"
  | "month"
  | "hour"
  /** Moeda local por dólar. */
  | "rate"
  | "level";

export interface Indicator {
  label: string;
  unit: IndicatorUnit;
  /** O que o número mede, em uma frase. */
  about: string;
}

export const INDICATORS = {
  // Preços e emprego em geral
  "price.ppp": { label: "Paridade de poder de compra", unit: "rate", about: "Quanto da moeda local compra o mesmo que 1 dólar compra nos Estados Unidos, no consumo das famílias." },
  "price.fx": { label: "Câmbio médio", unit: "rate", about: "Média do ano, em moeda local por dólar." },
  "labour.unemployment": { label: "Desemprego", unit: "percent", about: "Pessoas sem trabalho e procurando, sobre a força de trabalho. Vale para todas as profissões." },
  "labour.unemployment_youth": { label: "Desemprego de 15 a 24 anos", unit: "percent", about: "A mesma conta, só com jovens de 15 a 24 anos." },
  "labour.employed": { label: "Pessoas ocupadas", unit: "count", about: "Total de pessoas trabalhando no país." },

  // Tamanho do mercado de tecnologia
  "tech.employed": { label: "Profissionais de tecnologia", unit: "count", about: "Pessoas ocupadas como profissionais ou técnicos de tecnologia da informação." },
  "tech.share": { label: "Especialistas em tecnologia no emprego", unit: "percent", about: "Parte das pessoas ocupadas que trabalha com tecnologia, na definição mais ampla do Eurostat." },
  "ads.tech_share": { label: "Tecnologia nos anúncios de vagas", unit: "percent", about: "Parte dos anúncios de vagas on-line que é para especialistas em tecnologia." },
  "ads.tech_change": { label: "Anúncios de vagas de tecnologia em um ano", unit: "change", about: "Variação no número de anúncios on-line para especialistas em tecnologia, sobre o mesmo trimestre do ano anterior." },
  "vacancies.tech_sector": { label: "Vagas abertas no setor de tecnologia", unit: "count", about: "Vagas em aberto nas empresas do setor, segundo pesquisa oficial com empregadores." },
  "vacancies.tech_rate": { label: "Taxa de vagas no setor de tecnologia", unit: "percent", about: "Vagas em aberto sobre o total de postos do setor, ocupados e vagos." },
  "vacancies.occupation": { label: "Vagas abertas na profissão", unit: "count", about: "Vagas em aberto para a profissão, segundo pesquisa oficial com empregadores." },
  "postings.index": { label: "Anúncios de vagas no Indeed", unit: "index", about: "Índice dos anúncios de vagas, com ajuste sazonal. 100 é o nível de 1º de fevereiro de 2020." },
  "postings.remote_share": { label: "Vagas com trabalho remoto ou híbrido", unit: "percent", about: "Parte dos anúncios do Indeed que cita trabalho remoto ou híbrido." },
  "postings.ai_share": { label: "Vagas que citam inteligência artificial", unit: "percent", about: "Parte dos anúncios do Indeed que cita inteligência artificial." },

  // Salários e impostos
  "salary.year": { label: "Salário anual", unit: "year", about: "Salário bruto por ano na profissão." },
  "salary.hour": { label: "Salário por hora", unit: "hour", about: "Salário bruto por hora na profissão." },
  "salary.month": { label: "Rendimento mensal", unit: "month", about: "Rendimento bruto por mês de quem trabalha na profissão, somando todos os trabalhos." },
  "salary.offered_hour": { label: "Salário oferecido por hora", unit: "hour", about: "Média do salário oferecido nas vagas em aberto." },
  "salary.sector_year": { label: "Salário anual no setor de tecnologia", unit: "year", about: "Média do salário bruto anual no setor de informação e comunicação." },
  "salary.survey_usd": { label: "Remuneração anual declarada", unit: "year", about: "Remuneração bruta anual informada por quem respondeu à pesquisa, em dólar." },
  "tax.net_rate": { label: "Imposto e contribuição sobre o salário", unit: "percent", about: "Imposto de renda e contribuição do empregado, em % do salário bruto. Pessoa solteira, sem filhos." },
  "tax.gross_wage": { label: "Salário de referência do imposto", unit: "year", about: "Salário bruto anual a que a alíquota se refere." },

  // Profissões
  "jobs.employed": { label: "Pessoas empregadas", unit: "count", about: "Pessoas empregadas na profissão." },
  "jobs.projected": { label: "Emprego projetado", unit: "count", about: "Pessoas empregadas na profissão no fim da projeção." },
  "jobs.growth": { label: "Crescimento projetado", unit: "change", about: "Variação do emprego na profissão entre o começo e o fim da projeção." },
  "jobs.openings": { label: "Vagas por ano na projeção", unit: "count", about: "Média anual de vagas, por crescimento e por reposição de quem sai." },
  "req.education": { label: "Formação exigida", unit: "percent", about: "Nível de formação que quem trabalha na profissão diz ser exigido para começar." },
  "req.technology": { label: "Tecnologias da profissão", unit: "level", about: "Ferramentas ligadas à profissão que aparecem com frequência nas vagas dos Estados Unidos." },
  "req.job_zone": { label: "Preparo exigido", unit: "level", about: "Nível de preparo, de 1 (pouco) a 5 (muito)." },

  // Tecnologias
  "tech.usage": { label: "Uso entre desenvolvedores", unit: "percent", about: "Parte de quem respondeu à pesquisa que usou a tecnologia no último ano." },
  "code.pushers": { label: "Pessoas programando na linguagem", unit: "count", about: "Contas que enviaram código na linguagem ao GitHub no trimestre." },

  // Vagas lidas pelo Farol
  "farol.open": { label: "Vagas abertas lidas pelo Farol", unit: "count", about: "Vagas de tecnologia abertas nas fontes que o Farol lê." },
  "farol.share": { label: "Parte das vagas lidas", unit: "percent", about: "Parte das vagas de tecnologia lidas pelo Farol." },
  "farol.company": { label: "Vagas por empresa", unit: "count", about: "Vagas de tecnologia abertas por empresa, nas fontes que o Farol lê." },
} as const satisfies Record<string, Indicator>;

export type IndicatorKey = keyof typeof INDICATORS;

export const isIndicator = (key: string): key is IndicatorKey => key in INDICATORS;
export const indicator = (key: IndicatorKey): Indicator => INDICATORS[key];

/** Setores do índice do Indeed que o Farol acompanha. */
export const POSTING_SECTORS = {
  software: "Desenvolvimento de software",
  data: "Dados e análise",
  systems: "Sistemas e soluções de TI",
  support: "Infraestrutura, operações e suporte de TI",
} as const;
export type PostingSector = keyof typeof POSTING_SECTORS;

/** Grupos de tecnologias das pesquisas e das vagas. */
export const TECH_GROUPS = {
  language: "Linguagens de programação",
  framework: "Frameworks",
  database: "Bancos de dados",
  cloud: "Nuvem e infraestrutura",
  data: "Dados e IA",
} as const;
export type TechGroup = keyof typeof TECH_GROUPS;
