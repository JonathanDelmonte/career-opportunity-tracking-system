/** Fontes da inteligência de mercado. É o que aparece em "Fontes e método" e ao lado de cada número. */

export type DatasetKind = "official" | "survey" | "platform" | "own";

export interface MarketDatasetInfo {
  label: string;
  /** Quem publica, para citar ao lado do número. */
  provider: string;
  kind: DatasetKind;
  /** O que o Farol usa desta fonte. */
  uses: string;
  /** Página em que a pessoa pode conferir os números. */
  url: string;
  license: string;
  licenseUrl: string;
  /** Citação exigida pela licença. */
  attribution: string;
  /** `live`: lida pelo Farol. `file`: arquivo grande, que acompanha o Farol e é atualizado com ele. `own`: contas do Farol. */
  mode: "live" | "file" | "own";
  /** Intervalo entre leituras, em dias. */
  everyDays: number;
  /** O que esse dado não mostra. */
  caveat: string;
}

const CC_BY = { license: "CC BY 4.0", licenseUrl: "https://creativecommons.org/licenses/by/4.0/deed.pt-br" } as const;
const OGL = { license: "Open Government Licence 3.0", licenseUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" } as const;
const ODBL = { license: "ODbL 1.0", licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/" } as const;
const EUROSTAT = { provider: "Eurostat", kind: "official", mode: "live", license: "CC BY 4.0", licenseUrl: "https://ec.europa.eu/eurostat/help/copyright-notice" } as const;
const INDEED = { provider: "Indeed Hiring Lab", kind: "platform", mode: "live", attribution: "Indeed Hiring Lab", ...CC_BY } as const;

/** Respostas da pesquisa de salários necessárias para mostrar a mediana de um país, profissão ou faixa. */
export const SURVEY_MIN_ANSWERS = 20;

export const MARKET_DATASETS = {
  worldbank: {
    label: "Preços, câmbio e desemprego",
    provider: "Banco Mundial",
    kind: "official",
    uses: "Custo de vida, câmbio médio e desemprego de cada país.",
    url: "https://data.worldbank.org/indicator/PA.NUS.PRVT.PP",
    ...CC_BY,
    attribution: "Banco Mundial, World Development Indicators",
    mode: "live",
    everyDays: 14,
    caveat: "O desemprego é estimado por um modelo da OIT e vale para todas as profissões.",
  },
  ilostat: {
    label: "Pessoas ocupadas em tecnologia",
    provider: "OIT (ILOSTAT)",
    kind: "official",
    uses: "Quantas pessoas trabalham com tecnologia em cada país e como esse número mudou.",
    url: "https://ilostat.ilo.org/data/",
    ...CC_BY,
    attribution: "Organização Internacional do Trabalho, ILOSTAT",
    mode: "live",
    everyDays: 14,
    caveat: "Vem de pesquisas domiciliares de cada país, com datas e métodos diferentes. Japão, Coreia do Sul e Nova Zelândia, entre outros, não publicam esse recorte.",
  },
  eurostat_ict: {
    label: "Especialistas em tecnologia na Europa",
    ...EUROSTAT,
    uses: "Quantos especialistas em tecnologia trabalham em cada país europeu.",
    url: "https://ec.europa.eu/eurostat/databrowser/view/isoc_sks_itspt/default/table?lang=en",
    attribution: "Eurostat, isoc_sks_itspt",
    everyDays: 14,
    caveat: "A definição é mais ampla que a da OIT: inclui, por exemplo, gestão e eletrônica.",
  },
  eurostat_ads: {
    label: "Anúncios de vagas de tecnologia na Europa",
    ...EUROSTAT,
    uses: "Peso da tecnologia nos anúncios de vagas e a variação em um ano.",
    url: "https://ec.europa.eu/eurostat/databrowser/view/isoc_sk_oja1/default/table?lang=en",
    attribution: "Eurostat, isoc_sk_oja1 e isoc_sk_oja3",
    everyDays: 14,
    caveat: "Estatística em desenvolvimento, segundo o próprio Eurostat. Mudanças nos sites lidos também mexem no número.",
  },
  eurostat_vacancies: {
    label: "Vagas abertas no setor de tecnologia na Europa",
    ...EUROSTAT,
    uses: "Vagas em aberto e taxa de vagas no setor de telecomunicações, programação e serviços de informação.",
    url: "https://ec.europa.eu/eurostat/databrowser/view/jvs_q_r21/default/table?lang=en",
    attribution: "Eurostat, jvs_q_r21",
    everyDays: 14,
    caveat: "Conta as vagas do setor, em qualquer profissão. Vagas de tecnologia em bancos ou no varejo ficam de fora. Nem todos os países publicam.",
  },
  eurostat_earnings: {
    label: "Salários no setor de tecnologia na Europa",
    ...EUROSTAT,
    uses: "Salário médio de profissionais e de técnicos do setor de informação e comunicação.",
    url: "https://ec.europa.eu/eurostat/databrowser/view/earn_ses22_49/default/table?lang=en",
    attribution: "Eurostat, Structure of Earnings Survey 2022 (earn_ses22_49)",
    everyDays: 30,
    caveat: "A pesquisa sai a cada quatro anos; a mais recente é de 2022. Cobre empresas com 10 empregados ou mais.",
  },
  eurostat_tax: {
    label: "Imposto sobre o salário nos países da UE fora da OCDE",
    ...EUROSTAT,
    uses: "Imposto e contribuição do empregado em Bulgária, Chipre, Croácia, Malta e Romênia.",
    url: "https://ec.europa.eu/eurostat/databrowser/view/earn_nt_taxrate/default/table?lang=en",
    attribution: "Eurostat, earn_nt_taxrate e earn_nt_net",
    everyDays: 30,
    caveat: "Pessoa solteira, sem filhos. Não inclui impostos sobre consumo nem regimes especiais para estrangeiros.",
  },
  oecd_tax: {
    label: "Imposto sobre o salário",
    provider: "OCDE",
    kind: "official",
    uses: "Imposto de renda e contribuição do empregado em 38 países, para três níveis de salário.",
    url: "https://www.oecd.org/en/publications/taxing-wages_20725124.html",
    license: "Termos de uso da OCDE",
    licenseUrl: "https://www.oecd.org/en/about/terms-conditions.html",
    attribution: "OCDE, Taxing Wages",
    mode: "live",
    everyDays: 30,
    caveat: "Pessoa solteira, sem filhos. Não inclui impostos sobre consumo nem regimes especiais para estrangeiros.",
  },
  ibge_census: {
    label: "Rendimento por profissão no Brasil",
    provider: "IBGE",
    kind: "official",
    uses: "Quantas pessoas trabalham em cada profissão no Brasil e quanto ganham.",
    url: "https://sidra.ibge.gov.br/tabela/10283",
    license: "Dados abertos do governo federal (Decreto 8.777/2016)",
    licenseUrl: "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2016/decreto/d8777.htm",
    attribution: "IBGE, Censo Demográfico 2022, tabela 10283",
    mode: "live",
    everyDays: 60,
    caveat: "Valores de 2022, sem correção pela inflação. Inclui quem trabalha por conta própria e sem carteira, e soma todos os trabalhos da pessoa.",
  },
  statcan_employment: {
    label: "Pessoas ocupadas em tecnologia no Canadá",
    provider: "Statistics Canada",
    kind: "official",
    uses: "Quantas pessoas trabalham no grupo que reúne tecnologia, para comparar o Canadá com os números da OIT.",
    url: "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410041601",
    license: "Statistics Canada Open Licence",
    licenseUrl: "https://www.statcan.gc.ca/en/terms-conditions/open-licence",
    attribution: "Statistics Canada, tabela 14-10-0416-01. O Farol adaptou os dados, sem endosso do Statistics Canada",
    mode: "live",
    everyDays: 30,
    caveat: "O grupo 212 da classificação canadense junta tecnologia e dados com arquitetura, urbanismo e matemática.",
  },
  statcan_vacancies: {
    label: "Vagas e salário oferecido no Canadá",
    provider: "Statistics Canada",
    kind: "official",
    uses: "Vagas em aberto e salário médio oferecido por profissão, a cada trimestre.",
    url: "https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410044401",
    license: "Statistics Canada Open Licence",
    licenseUrl: "https://www.statcan.gc.ca/en/terms-conditions/open-licence",
    attribution: "Statistics Canada, tabela 14-10-0444-01. O Farol adaptou os dados, sem endosso do Statistics Canada",
    mode: "live",
    everyDays: 14,
    caveat: "Sem ajuste sazonal: compare com o mesmo trimestre do ano anterior.",
  },
  ons_vacancies: {
    label: "Vagas em informação e comunicação no Reino Unido",
    provider: "ONS (Reino Unido)",
    kind: "official",
    uses: "Vagas em aberto no setor de informação e comunicação, média de três meses.",
    url: "https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/jp9p/lms",
    ...OGL,
    attribution: "Office for National Statistics, série JP9P",
    mode: "live",
    everyDays: 14,
    caveat: "Conta as vagas do setor, em qualquer profissão, e inclui mídia e telecomunicações.",
  },
  indeed_sectors: {
    label: "Anúncios de vagas por área no Indeed",
    ...INDEED,
    uses: "Tendência dos anúncios de vagas de tecnologia em seis países, desde 2020.",
    url: "https://github.com/hiring-lab/job_postings_tracker",
    everyDays: 7,
    caveat: "É um índice: mostra se há mais ou menos anúncios que em fevereiro de 2020, não quantos são. Só cobre o Indeed.",
  },
  indeed_remote: {
    label: "Trabalho remoto nos anúncios do Indeed",
    ...INDEED,
    uses: "Parte dos anúncios que cita trabalho remoto ou híbrido, no geral e em tecnologia.",
    url: "https://github.com/hiring-lab/remote-tracker",
    everyDays: 14,
    caveat: "Junta remoto e híbrido. Não diz se a vaga aceita quem mora em outro país.",
  },
  indeed_ai: {
    label: "Inteligência artificial nos anúncios do Indeed",
    ...INDEED,
    uses: "Parte dos anúncios que cita inteligência artificial.",
    url: "https://github.com/hiring-lab/ai-tracker",
    everyDays: 14,
    caveat: "Considera todas as profissões, não só as de tecnologia.",
  },
  github_languages: {
    label: "Linguagens usadas no GitHub por país",
    provider: "GitHub Innovation Graph",
    kind: "platform",
    uses: "Linguagens com mais pessoas programando em cada país.",
    url: "https://innovationgraph.github.com/global-metrics/programming-languages",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/deed.pt-br",
    attribution: "GitHub Innovation Graph",
    mode: "live",
    everyDays: 30,
    caveat: "Mostra uso, não procura das empresas. Inclui estudantes e projetos pessoais, e só código público.",
  },
  bls: {
    label: "Salários e projeções por profissão nos Estados Unidos",
    provider: "BLS (EUA)",
    kind: "official",
    uses: "Faixas de salário, pessoas empregadas e crescimento projetado para dez anos.",
    url: "https://www.bls.gov/ooh/computer-and-information-technology/",
    license: "Domínio público, via O*NET OnLine (CC BY 4.0)",
    licenseUrl: "https://www.onetonline.org/help/license",
    attribution: "U.S. Bureau of Labor Statistics, lido em O*NET OnLine, do U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), sob a licença CC BY 4.0. O*NET® é marca da USDOL/ETA. O Farol adaptou os dados; a USDOL/ETA não aprovou, endossou nem testou essas mudanças",
    mode: "file",
    everyDays: 1,
    caveat: "Conta empregados, sem autônomos nos salários. A projeção é uma estimativa e não prevê crises.",
  },
  onet: {
    label: "Tecnologias e formação por profissão",
    provider: "O*NET 31.1 (EUA)",
    kind: "official",
    uses: "Ferramentas mais pedidas nas vagas, formação exigida e preparo de cada profissão.",
    url: "https://www.onetonline.org/find/family?f=15",
    ...CC_BY,
    attribution: "O*NET 31.1 Database, do U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), sob a licença CC BY 4.0. O*NET® é marca da USDOL/ETA. O Farol adaptou os dados; a USDOL/ETA não aprovou, endossou nem testou essas mudanças",
    mode: "file",
    everyDays: 1,
    caveat: "Descreve o mercado dos Estados Unidos. A formação vem de amostras pequenas de trabalhadores.",
  },
  ashe: {
    label: "Salários por profissão no Reino Unido",
    provider: "ONS (Reino Unido)",
    kind: "official",
    uses: "Faixas de salário anual de quem trabalha em tempo integral.",
    url: "https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/datasets/occupation4digitsoc2010ashetable14",
    ...OGL,
    attribution: "Office for National Statistics, Annual Survey of Hours and Earnings, tabela 14",
    mode: "file",
    everyDays: 1,
    caveat: "Dados provisórios de 2026. Não inclui autônomos.",
  },
  jobbank: {
    label: "Salários por profissão no Canadá",
    provider: "Job Bank (Canadá)",
    kind: "official",
    uses: "Faixas de salário por hora em cada profissão.",
    url: "https://open.canada.ca/data/en/dataset/adad580f-76b0-4502-bd05-20c125de9116",
    license: "Open Government Licence – Canada",
    licenseUrl: "https://open.canada.ca/en/open-government-licence-canada",
    attribution: "Employment and Social Development Canada, Job Bank Wages 2026",
    mode: "file",
    everyDays: 1,
    caveat: "Valores por hora. O valor anual é uma conta do Farol, com 2.080 horas por ano.",
  },
  so_salaries: {
    label: "Remuneração declarada por desenvolvedores",
    provider: "Stack Overflow",
    kind: "survey",
    uses: "Remuneração por país, por profissão e por tempo de experiência, com a mesma pergunta em todos os países.",
    url: "https://survey.stackoverflow.co/2025",
    ...ODBL,
    attribution: "Stack Overflow Developer Survey 2025. As contas do Farol sobre esses dados também estão sob a ODbL",
    mode: "file",
    everyDays: 1,
    caveat: "Responde quem quer, e o valor é declarado pela própria pessoa. Quem ganha mais e fala inglês costuma aparecer mais. Boa para comparar países, menos para saber o salário típico.",
  },
  so_technologies: {
    label: "Tecnologias usadas por desenvolvedores",
    provider: "Stack Overflow",
    kind: "survey",
    uses: "Linguagens, bancos de dados, nuvem e frameworks mais usados, e a evolução desde 2021.",
    url: "https://survey.stackoverflow.co/2026/technology",
    ...ODBL,
    attribution: "Stack Overflow Developer Survey 2021–2026, reunida por DataHub. As contas do Farol sobre esses dados também estão sob a ODbL",
    mode: "live",
    everyDays: 60,
    caveat: "Mostra o que as pessoas usam, não o que as empresas pedem. Responde quem quer.",
  },
  farol_vacancies: {
    label: "Vagas de tecnologia lidas pelo Farol",
    provider: "Farol",
    kind: "own",
    uses: "Tecnologias, idiomas, formação, nível, modalidade e empresas nas vagas abertas.",
    url: "/inteligencia/fontes#farol_vacancies",
    license: "Contas do Farol sobre anúncios públicos",
    licenseUrl: "/inteligencia/fontes#farol_vacancies",
    attribution: "Farol, sobre vagas de Remotive, Arbeitnow, Himalayas, Remote OK, Jobicy, comunidades no GitHub, Platsbanken e quadros oficiais de empresas",
    mode: "own",
    everyDays: 3,
    caveat: "É a amostra que chega às suas buscas, não o mercado inteiro. Pesa para vagas remotas e em inglês.",
  },
} as const satisfies Record<string, MarketDatasetInfo>;

export type DatasetKey = keyof typeof MARKET_DATASETS;

export const DATASET_KEYS = Object.keys(MARKET_DATASETS) as DatasetKey[];
export const isDataset = (key: string): key is DatasetKey => key in MARKET_DATASETS;
export const dataset = (key: DatasetKey): MarketDatasetInfo => MARKET_DATASETS[key];

export const KIND_LABELS: Record<DatasetKind, string> = {
  official: "Estatística oficial",
  survey: "Pesquisa com voluntários",
  platform: "Dados de uma plataforma",
  own: "Amostra do Farol",
};
