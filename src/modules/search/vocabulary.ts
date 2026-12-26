import { technologiesIn } from "@/modules/market/technologies";
import { AREAS, type Area } from "@/modules/sources/areas";
import { normalizeText } from "@/modules/sources/text";

/**
 * Nomes de profissões, assuntos e áreas em português e em inglês. "Analista de dados" também procura "data
 * analyst": a mesma vaga aparece com os dois nomes, até no Brasil. São tabelas, sem IA: o que não está nelas é
 * procurado como a pessoa escreveu.
 */

/** Profissão = em inglês = atividade = atividade em inglês. O primeiro nome é o mais usado nos anúncios. */
const ROLES = `
desenvolvedor, desenvolvedora, programador, programadora, dev = developer, engineer = desenvolvimento, programação = development
engenheiro, engenheira = engineer = engenharia = engineering
engenheiro de minas, engenheira de minas = mining engineer = engenharia de minas = mining engineering
analista = analyst = análise = analysis, analytics
cientista = scientist = ciência = science
arquiteto, arquiteta = architect = arquitetura = architecture
técnico, técnica = technician
assistente = assistant
auxiliar, ajudante = assistant, helper
gerente, gestor, gestora = manager = gerência, gestão = management
coordenador, coordenadora = coordinator = coordenação = coordination
supervisor, supervisora = supervisor = supervisão = supervision
diretor, diretora = director
líder = lead, leader
especialista = specialist
consultor, consultora = consultant = consultoria = consulting
professor, professora = teacher, professor = docência = teaching
instrutor, instrutora = instructor, trainer
tutor, tutora = tutor
pedagogo, pedagoga = educator = pedagogia = pedagogy
pesquisador, pesquisadora = researcher = pesquisa = research
enfermeiro, enfermeira = nurse = enfermagem = nursing
médico, médica = physician, doctor = medicina = medicine
fisioterapeuta = physiotherapist, physical therapist = fisioterapia = physiotherapy
psicólogo, psicóloga = psychologist = psicologia = psychology
nutricionista = nutritionist, dietitian = nutrição = nutrition
farmacêutico, farmacêutica = pharmacist = farmácia = pharmacy
dentista = dentist = odontologia = dental
veterinário, veterinária, médico veterinário, médica veterinária = veterinarian = medicina veterinária = veterinary
técnico de enfermagem, técnica de enfermagem, auxiliar de enfermagem = nursing assistant, practical nurse
cuidador, cuidadora = caregiver, carer
terapeuta = therapist = terapia = therapy
fonoaudiólogo, fonoaudióloga = speech therapist = fonoaudiologia = speech therapy
assistente social = social worker = serviço social = social work
educador físico, educadora física, personal trainer = personal trainer, fitness trainer = educação física = physical education
designer = designer = design = design
ilustrador, ilustradora = illustrator = ilustração = illustration
animador, animadora = animator = animação = animation
fotógrafo, fotógrafa = photographer = fotografia = photography
editor, editora = editor = edição = editing
redator, redatora = writer, copywriter = redação = writing
jornalista = journalist = jornalismo = journalism
tradutor, tradutora = translator = tradução = translation
intérprete = interpreter = interpretação = interpreting
revisor, revisora = proofreader
produtor, produtora = producer
arte-finalista = artworker
vendedor, vendedora = sales, salesperson = vendas = sales
representante = representative
promotor, promotora = promoter
executivo, executiva = executive
atendente = attendant = atendimento = customer service, customer support
operador, operadora = operator
recepcionista = receptionist = recepção = reception
secretário, secretária = secretary
administrador, administradora = administrator = administração = administration
contador, contadora = accountant = contabilidade = accounting
economista = economist = economia = economics
auditor, auditora = auditor = auditoria = audit
advogado, advogada = lawyer, attorney = advocacia, direito = law, legal
recrutador, recrutadora = recruiter = recrutamento, recrutamento e seleção = recruitment, recruiting
comprador, compradora = buyer = compras = purchasing, procurement
corretor, corretora = broker = corretagem = brokerage
corretor de imóveis, corretora de imóveis = real estate agent, real estate broker
motorista = driver
entregador, entregadora = delivery driver, courier = entregas = delivery
estoquista, almoxarife = stock clerk, warehouse = estoque, almoxarifado = warehouse
cozinheiro, cozinheira = cook, chef = cozinha = kitchen
confeiteiro, confeiteira = pastry chef = confeitaria = pastry
padeiro, padeira = baker = panificação = bakery
açougueiro, açougueira = butcher
garçom, garçonete = waiter, waitress
barbeiro, barbeira = barber
cabeleireiro, cabeleireira = hairdresser
esteticista = beautician, esthetician = estética = beauty
faxineiro, faxineira, auxiliar de limpeza = cleaner, cleaning = limpeza, faxina = cleaning
camareira, camareiro = housekeeper, room attendant
auxiliar de serviços gerais, serviços gerais = cleaner, janitor
zelador, zeladora = janitor, caretaker
porteiro, porteira = doorman, receptionist = portaria = concierge
vigilante, vigia, segurança patrimonial = security guard = vigilância = security
bombeiro, bombeira = firefighter
babá = nanny, babysitter
jardineiro, jardineira = gardener = jardinagem = gardening
eletricista = electrician = elétrica = electrical
mecânico, mecânica = mechanic
soldador, soldadora = welder = soldagem, solda = welding
encanador, encanadora = plumber = encanamento = plumbing
pedreiro, pedreira = bricklayer, mason = alvenaria = masonry
carpinteiro, carpinteira, marceneiro, marceneira = carpenter = carpintaria, marcenaria = carpentry
pintor, pintora = painter = pintura = painting
montador, montadora = assembler, fitter = montagem = assembly
torneiro mecânico, torneira mecânica = machinist, lathe operator = usinagem = machining
costureiro, costureira = seamstress, tailor = costura = sewing
estilista = fashion designer = moda = fashion
desenhista, projetista = drafter, designer
topógrafo, topógrafa = surveyor = topografia = surveying
inspetor, inspetora = inspector = inspeção = inspection
testador, testadora = tester = testes = testing
operador de caixa, operadora de caixa, caixa = cashier
repositor, repositora = stocker, shelf stacker
comissário de bordo, comissária de bordo = flight attendant, cabin crew
guia de turismo, guia turístico = tour guide
piloto = pilot
bibliotecário, bibliotecária = librarian = biblioteconomia = library
químico, química = chemist = química = chemistry
físico = physicist = física = physics
biólogo, bióloga = biologist = biologia = biology
geólogo, geóloga = geologist = geologia = geology
agrônomo, agrônoma, engenheiro agrônomo, engenheira agrônoma = agronomist = agronomia = agronomy
estatístico, estatística = statistician = estatística = statistics
matemático, matemática = mathematician = matemática = mathematics
biomédico, biomédica = biomedical scientist = biomedicina = biomedical
músico = musician = música = music
agente = agent
gerente de projetos, gestor de projetos, gestora de projetos = project manager = gestão de projetos, gerenciamento de projetos = project management
`;

/** Assunto que acompanha a profissão = em inglês. "de" na frente é a ligação: "analista de dados". */
const TOPICS = `
de dados = data
de banco de dados, de bancos de dados = database
de machine learning, de aprendizado de máquina = machine learning
de inteligência artificial, de ia = ai, artificial intelligence, machine learning
de inteligência de negócios, de bi, de business intelligence = business intelligence, bi
de software = software
de sistemas = systems
de sistemas embarcados, de software embarcado = embedded
front-end, frontend = front end, frontend
back-end, backend = back end, backend
full stack, fullstack = full stack, fullstack
de aplicativos, mobile = mobile, app
de jogos, de games = game, games
de nuvem, cloud, de computação em nuvem = cloud
de segurança da informação, de cibersegurança, de segurança cibernética = security, cybersecurity
de redes = network
de infraestrutura = infrastructure
de ti, de tecnologia da informação, de informática, de tecnologia = it, technology
de suporte = support, technical support
de suporte técnico = technical support, it support
de testes, de qualidade de software, de testes de software = qa, test
de qualidade = quality
de produto, de produtos, de produtos digitais = product
de projetos, de projeto = project
de processos = process
de negócios = business
de requisitos = requirements
de inovação = innovation
de marketing digital = digital marketing
de marketing = marketing
de redes sociais, de mídias sociais, de social media = social media
de conteúdo = content
de comunicação = communications, communication
de publicidade, de propaganda = advertising
de relações públicas = public relations, pr
de eventos = events, event
de mídia paga, de tráfego pago, de tráfego = paid media, performance marketing
de marca, de branding = brand, branding
de e-commerce, de ecommerce, de comércio eletrônico = e commerce, ecommerce
de vendas, comercial = sales
de contas = account
de comércio exterior, de importação e exportação, de importação, de exportação = foreign trade, import export
de compras, de suprimentos = purchasing, procurement
de atendimento ao cliente, de atendimento, de suporte ao cliente = customer service, customer support
de sucesso do cliente, de customer success = customer success
de relacionamento com o cliente, de relacionamento = customer relations, customer relationship
de telemarketing, de call center = call center, telemarketing
administrativo, administrativa, de administração = administrative, admin
de escritório = office
de operações = operations
de estratégia, de planejamento estratégico = strategy
de planejamento = planning
financeiro, financeira, de finanças = financial, finance
contábil, de contabilidade = accounting
fiscal, tributário, tributária = tax
de investimentos = investment
de riscos, de risco = risk
de crédito = credit
de folha de pagamento, de departamento pessoal = payroll
de faturamento = billing
de tesouraria = treasury
de cobrança = collections
de controladoria = controlling
de auditoria = audit
de custos = cost
de cargos e salários, de remuneração = compensation
de contas a pagar = accounts payable
de contas a receber = accounts receivable
bancário, bancária = bank, banking
de recursos humanos, de rh = human resources, hr
de recrutamento e seleção, de recrutamento = recruitment, talent acquisition
de gestão de pessoas, de pessoas = people
de treinamento, de treinamento e desenvolvimento = training, learning development
jurídico, jurídica = legal
de contratos = contracts, contract
trabalhista = labor, employment
de propriedade intelectual, de patentes = patent, intellectual property
de logística = logistics
de estoque, de almoxarifado = warehouse, inventory
de transporte, de transportes = transport, transportation
de cadeia de suprimentos, de supply chain = supply chain
de empilhadeira = forklift
de caminhão = truck
de ônibus = bus
de expedição = shipping
de produção = production
de manutenção = maintenance
mecânico, mecânica = mechanical
elétrico, elétrica = electrical
eletrônico, eletrônica = electronics, electronic
eletrotécnico, eletrotécnica = electrical
civil = civil
químico, química = chemical
industrial = industrial
de obras, de construção, de construção civil = construction
de automação, de automação industrial = automation
mecatrônico, mecatrônica = mechatronics
de energia = energy
de energias renováveis, de energia renovável = renewable energy
de energia solar = solar
de materiais = materials
de alimentos = food
de minas, de mineração = mining
de petróleo, de petróleo e gás = petroleum, oil gas
naval = naval, marine
aeronáutico, aeronáutica, aeroespacial = aerospace, aeronautical
automotivo, automotiva = automotive
de telecomunicações, de telecom = telecommunications, telecom
da computação, de computação = computer
de máquinas = machine
de segurança do trabalho = safety, occupational safety
de segurança = security
de estruturas, estrutural = structural
de refrigeração = hvac, refrigeration
ambiental, de meio ambiente = environmental
agrícola, agropecuário, agropecuária = agricultural
florestal = forest, forestry
de sustentabilidade = sustainability
de saúde = health, healthcare
de saúde mental = mental health
de enfermagem = nursing
hospitalar = hospital
de farmácia = pharmacy
de laboratório = laboratory, lab
clínico, clínica = clinical
de radiologia = radiology
veterinário, veterinária = veterinary
de saúde bucal, odontológico, odontológica = dental
biomédico, biomédica = biomedical
de idosos = elderly
de educação = education
de educação infantil = early childhood, kindergarten
pedagógico, pedagógica = educational
universitário, universitária = university
de inglês, inglês = english
de português, português = portuguese
de espanhol, espanhol = spanish
de francês, francês = french
de alemão, alemão = german
de italiano, italiano = italian
de matemática = mathematics, math
de música = music
de história = history
de ciências = science
de física = physics
de química = chemistry
de biologia = biology
de geografia = geography
de artes = art
de cozinha = kitchen
de limpeza = cleaning
de loja, de lojas = store, retail
de varejo = retail
de restaurante = restaurant
de hotelaria, de hotel = hotel, hospitality
de turismo, de viagens = travel, tourism
de supermercado = supermarket, grocery
de moda = fashion
de beleza = beauty
gráfico, gráfica = graphic
de interiores = interior
de vídeo, de vídeos = video
de som, de áudio = audio, sound
de experiência do usuário, de ux = user experience, ux
de interface, de ui = ui, interface
criativo, criativa, de criação = creative
de arte = art
de motion, de motion design = motion
de imóveis, imobiliário, imobiliária = real estate
de seguros = insurance
internacional = international
de pesquisa = research
de pesquisa de mercado = market research
técnico, técnica = technical
de férias, de verão = summer
interno, interna = internal
externo, externa = external
nômade digital = digital nomad
intercâmbio de trabalho = work and travel, work exchange
de inverno = winter
de bolsa de estudos, de bolsas de estudo, de bolsas de estudos = scholarship
de doutorado = phd, doctoral
de mestrado = master thesis
`;

/** Nome solto de uma área: quando é tudo o que a busca diz, vale a área, e não a palavra no título. */
const AREA_NAMES = `
SOFTWARE = software, programação, desenvolvimento, desenvolvimento de software, desenvolvimento de sistemas, engenharia de software, sistemas, software engineering, software development
SOFTWARE, DATA, IT = tecnologia, tecnologia da informação, ti, tech, informática, technology
DATA = dados, dados e ia
IT = infraestrutura, infraestrutura de ti
PRODUCT = produto, projeto, gestão de projetos, gestão de produtos
DESIGN = design, criação
MARKETING = marketing, comunicação, comunicação social, publicidade, propaganda, marketing e comunicação, publicidade e propaganda
SALES = venda, comercial, negócio, área comercial, sales
SUPPORT = atendimento, atendimento ao cliente, suporte ao cliente, sac, call center, telemarketing, customer service, customer support
MANAGEMENT = administração, administrativo, administrativa, gestão, escritório, secretariado
FINANCE = finança, financeiro, financeira, contabilidade, contábil, economia, mercado financeiro, controladoria, finance, accounting
HR = recursos humanos, rh, gestão de pessoas, departamento pessoal, human resources, hr
LEGAL = direito, jurídico, jurídica, advocacia, legal
ENGINEERING = engenharia, indústria, construção, construção civil, obra, engineering
LOGISTICS = logística, transporte, logística e transporte, logistics
AGRO = agro, agronegócio, agricultura, agropecuária, meio ambiente, ambiental, sustentabilidade
HEALTH = saúde, saúde e cuidados, healthcare
EDUCATION = educação, ensino, pesquisa, education
SERVICES = comércio, varejo, serviço, comércio e serviços, hotelaria, turismo, gastronomia, hotelaria e turismo, retail
`;

/** O que procurar nas fontes quando a busca diz só a área: em português e em inglês. */
const AREA_WORDS: Record<Area, [pt: string, en: string]> = {
  SOFTWARE: ["desenvolvedor", "software developer"],
  DATA: ["dados", "data"],
  IT: ["infraestrutura de ti", "it support"],
  PRODUCT: ["projetos", "product manager"],
  DESIGN: ["designer", "designer"],
  MARKETING: ["marketing", "marketing"],
  SALES: ["vendas", "sales"],
  SUPPORT: ["atendimento", "customer support"],
  MANAGEMENT: ["administrativo", "administrative assistant"],
  FINANCE: ["financeiro", "finance"],
  HR: ["recursos humanos", "human resources"],
  LEGAL: ["jurídico", "legal"],
  ENGINEERING: ["engenharia", "engineer"],
  LOGISTICS: ["logística", "logistics"],
  AGRO: ["ambiental", "environmental"],
  HEALTH: ["saúde", "healthcare"],
  EDUCATION: ["professor", "teacher"],
  SERVICES: ["loja", "retail"],
};
export const areaWords = (area: string): readonly string[] => AREA_WORDS[area as Area] ?? [];

interface Names {
  pt: string[];
  en: string[];
}
interface Role extends Names {
  activity: Names;
}

const cells = (table: string) => table.trim().split("\n").map((line) => line.split("=").map((cell) => cell.split(",").map((x) => x.trim())));

/** Palavras que só ligam as outras: "segurança do trabalho" e "segurança no trabalho" são a mesma coisa. */
const LINKS = new Set("de do da dos das em no na nos nas para com e a o as os ao aos of for in the and".split(" "));
const tokensOf = (text: string) => normalizeText(text).split(" ").filter((t) => t && !LINKS.has(t));
const keyOf = (text: string) => tokensOf(text).join(" ");

/** Plural de cada palavra, até a primeira ligação: "assistentes sociais", "analistas de dados". */
function pluralKey(name: string): string {
  const words = normalizeText(name).split(" ");
  const until = words.findIndex((w) => LINKS.has(w));
  return keyOf(words.map((w, i) => (until >= 0 && i >= until ? w : /cao$/.test(w) ? w.replace(/ao$/, "oes") : /[aeiou]l$/.test(w) ? w.replace(/l$/, "is") : /[rz]$/.test(w) ? `${w}es` : /m$/.test(w) ? w.replace(/m$/, "ns") : /s$/.test(w) ? w : `${w}s`)).join(" "));
}
const englishPlural = (name: string) => (/[^aeiou]y$/.test(name) ? name.replace(/y$/, "ies") : `${name}s`);

interface Found {
  role: Role;
  /** O nome no singular, como aparece nos anúncios. */
  name: string;
  activity: boolean;
}

const ROLE_BY_PT = new Map<string, Found>();
const ROLE_BY_EN = new Map<string, Found>();
const TOPIC_BY_PT = new Map<string, Names>();
const TOPIC_BY_EN = new Map<string, Names>();
const AREA_BY_NAME = new Map<string, Area[]>();
/** Expressões de várias palavras, para não se partirem em "trabalho" ou "gestão". */
const compounds = new Set<string>();

const put = <T>(map: Map<string, T>, key: string, value: T) => void (map.has(key) || map.set(key, value));
const bare = (topic: string) => topic.replace(/^d[ea] /, "");
const compound = (name: string) => normalizeText(name).includes(" ") && compounds.add(normalizeText(name));

const roles = cells(ROLES).map(([pt = [], en = [], activityPt = [], activityEn = []]): Role => ({ pt, en, activity: { pt: activityPt, en: activityEn } }));
for (const role of roles) {
  for (const name of role.pt) for (const key of [keyOf(name), pluralKey(name)]) put(ROLE_BY_PT, key, { role, name, activity: false });
  for (const name of role.pt) compound(name);
}
for (const role of roles) {
  // "Mecânica" e "química" são a profissão no feminino e também a atividade: na busca, quase sempre a atividade.
  for (const name of role.activity.pt) for (const key of [keyOf(name), pluralKey(name)]) ROLE_BY_PT.set(key, { role, name, activity: true });
  for (const name of role.activity.pt) compound(name);
}
// O primeiro nome vale mais: "engineer" é de engenharia, embora também sirva a quem desenvolve software.
for (const only of [true, false])
  for (const role of roles) for (const name of only ? role.en.slice(0, 1) : role.en) for (const key of [keyOf(name), keyOf(englishPlural(name))]) put(ROLE_BY_EN, key, { role, name, activity: false });
for (const role of roles) for (const name of role.activity.en) put(ROLE_BY_EN, keyOf(name), { role, name, activity: true });

for (const [pt = [], en = []] of cells(TOPICS)) {
  const topic = { pt, en };
  for (const name of pt) for (const key of [keyOf(bare(name)), pluralKey(bare(name))]) put(TOPIC_BY_PT, key, topic);
  for (const name of en) put(TOPIC_BY_EN, keyOf(name), topic);
  for (const name of [...pt.map(bare), ...en]) compound(name);
}
for (const [areas = [], names = []] of cells(AREA_NAMES))
  for (const name of names) {
    for (const key of [keyOf(name), pluralKey(name)]) put(AREA_BY_NAME, key, areas.filter((a): a is Area => (AREAS as readonly string[]).includes(a)));
    compound(name);
  }

/** Expressões conhecidas de várias palavras, das mais longas para as mais curtas, sem acentos. */
export const COMPOUNDS: readonly string[] = [...compounds].sort((a, b) => b.length - a.length);

/** Áreas de um nome solto: "marketing", "tecnologia da informação". */
export const areasNamed = (text: string): Area[] | null => AREA_BY_NAME.get(keyOf(text)) ?? null;

// ───────────────────────────── Nomes parecidos ─────────────────────────────

const LONGEST = 4;
const words = (text: string) => text.split(/\s+/).filter(Boolean);
const isLink = (word: string | undefined) => word !== undefined && LINKS.has(normalizeText(word));

interface Split extends Found {
  /** O que acompanha a profissão, como a pessoa escreveu: "de dados", "front-end". */
  rest: string;
  english: boolean;
}

/** Separa a profissão do assunto: "analista | de dados", "data | analyst". */
function splitRole(phrase: string): Split | null {
  const list = words(phrase);
  for (let size = Math.min(LONGEST, list.length); size >= 1; size--) {
    if (isLink(list[size - 1])) continue;
    const found = ROLE_BY_PT.get(keyOf(list.slice(0, size).join(" ")));
    if (found) return { ...found, rest: list.slice(size).join(" "), english: false };
  }
  for (let size = Math.min(LONGEST, list.length); size >= 1; size--) {
    const found = ROLE_BY_EN.get(keyOf(list.slice(-size).join(" ")));
    if (found) return { ...found, rest: list.slice(0, -size).join(" "), english: true };
  }
  return null;
}

/** Profissões que quase sempre vêm com um complemento, dividido com a anterior: "auxiliar ou assistente administrativo". */
const OPEN_ROLES = new Set("analista assistente auxiliar tecnico tecnica gerente coordenador coordenadora supervisor supervisora especialista consultor consultora operador operadora estagiario engenheiro engenheira".split(" "));

/** Completa as alternativas com o que elas dividem: "desenvolvedor java ou python", "auxiliar ou assistente administrativo". */
export function shareWords(options: string[]): string[] {
  const parts = options.map(splitRole);
  return options.map((option, i) => {
    const mine = parts[i];
    if (mine && !mine.rest && OPEN_ROLES.has(normalizeText(mine.name))) {
      const next = parts.slice(i + 1).find((p) => p && !p.english && OPEN_ROLES.has(normalizeText(p.name)) && p.rest);
      return next ? `${option} ${next.rest}` : option;
    }
    const first = parts[0];
    // "Vendas" é uma atividade e também o assunto de quem analisa, gerencia...
    const topic = !mine || (mine.activity && !mine.rest && TOPIC_BY_PT.has(keyOf(option)));
    if (!topic || i === 0 || !first || first.english || first.activity || !first.rest) return option;
    const link = words(first.rest)[0];
    return `${first.name}${isLink(link) && !isLink(words(option)[0]) && !isTechnology(option) ? ` ${link}` : ""} ${option}`;
  });
}

const isTechnology = (text: string) => technologiesIn(text).length > 0;
const PORTUGUESE_ENDINGS = /(?:dor|dora|tora|sora|eir[oa]|ista|ari[oa]|ente|logo|loga|tic[oa]|dic[oa]|gad[oa]|cao|gem|gio|^pcd)$/;
/** Pela grafia, parece português. É um palpite, para o que não está nas tabelas. */
const looksPortuguese = (text: string) => /[ãõç]/i.test(text) || words(text).some((w) => PORTUGUESE_ENDINGS.test(normalizeText(w)));
/** Palavras iguais nos dois idiomas. */
const INTERNATIONAL = new Set("marketing design software web mobile ux ui qa devops cloud seo crm erp sap b2b b2c saas it ti bi ia ai 3d 2d cad cnc plc scrum agile online digital social performance growth trade print motion studio video audio data media home office express junior senior".split(" "));

const isInternational = (token: string) => INTERNATIONAL.has(token) || isTechnology(token) || isTechnology(token[0]!.toUpperCase() + token.slice(1));

/** Idioma de um termo. Nulo quando ele serve aos dois, como "python" e "designer", ou quando não dá para saber. */
export function termLanguage(term: string): "pt" | "en" | null {
  const key = keyOf(term);
  if (key.split(" ").every((t) => isInternational(t) || (ROLE_BY_PT.has(t) && ROLE_BY_EN.has(t)))) return null;
  const split = splitRole(term);
  if (split) return split.english ? "en" : "pt";
  const [pt, en] = [TOPIC_BY_PT.has(key), TOPIC_BY_EN.has(key)];
  return pt === en ? (!pt && looksPortuguese(term) ? "pt" : null) : pt ? "pt" : "en";
}

/** Monta a expressão no outro idioma, pedaço a pedaço. Nulo quando sobra uma palavra sem tradução conhecida. */
function translate(text: string, to: "pt" | "en"): string[] | null {
  const tokens = tokensOf(text);
  let out = [""];
  for (let i = 0; i < tokens.length; ) {
    const size = [4, 3, 2, 1].find((n) => i + n <= tokens.length && (to === "en" ? TOPIC_BY_PT : TOPIC_BY_EN).has(tokens.slice(i, i + n).join(" ")));
    let options: string[];
    if (size) options = (to === "en" ? TOPIC_BY_PT : TOPIC_BY_EN).get(tokens.slice(i, i + size).join(" "))![to].slice(0, to === "en" ? 2 : 1);
    else {
      const token = tokens[i]!;
      if (!isInternational(token) && (to === "pt" || looksPortuguese(token) || /[ao]s?$/.test(token))) return null;
      options = [token];
    }
    out = out.flatMap((base) => options.map((o) => `${base} ${o}`.trim())).slice(0, 4);
    i += size ?? 1;
  }
  return out;
}

const masculine = (word: string) => word.replace(/a$/, "o");
const isPair = (a: string, b: string) => a !== b && masculine(normalizeText(a)) === masculine(normalizeText(b));

/** O mesmo assunto por outros nomes no próprio idioma: "de recursos humanos" ↔ "de rh". De "financeira", só "financeiro". */
const synonyms = (rest: string): string[] => TOPIC_BY_PT.get(keyOf(rest))?.pt.filter((x) => keyOf(x) !== keyOf(rest) && !(isPair(x, rest) && /a$/.test(x))) ?? [];

/** Concordância: "engenheira" pede "química", e "engenheiro", "químico". Os nomes que servem aos dois ficam com o que foi escrito. */
function agreeing(role: string, rest: string): string {
  const feminine = /a$/.test(role) && !/(?:ista|eta)$/.test(role);
  if (!feminine && !/(?:o|or)$/.test(role)) return rest;
  const pair = TOPIC_BY_PT.get(keyOf(rest))?.pt.find((x) => isPair(x, rest));
  return pair && /a$/.test(normalizeText(rest)) !== feminine ? pair : rest;
}

/** Como "desenvolvedor" aparece em inglês quando vem sozinho: "engineer" seria qualquer engenharia. */
const ALONE: Record<string, string[]> = { developer: ["developer", "software engineer"] };

/** Um de cada lista por vez, sem o que uma expressão anterior já acha: quem procura "caixa" acha "operador de caixa". */
export function interleave(lists: string[][]): string[] {
  const seen: string[][] = [];
  const out: string[] = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++)
    for (const list of lists) {
      const item = list[i];
      const tokens = tokensOf(item ?? "");
      if (item === undefined || !tokens.length || seen.some((known) => known.every((t) => tokens.includes(t)))) continue;
      seen.push(tokens);
      out.push(item);
    }
  return out;
}

/** Outros nomes da mesma busca, no feminino, no masculino e no outro idioma. O primeiro é o que a pessoa escreveu. */
export function similarTerms(phrase: string): string[] {
  const split = splitRole(phrase);
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
  if (!split) {
    const topic = TOPIC_BY_PT.get(keyOf(phrase)) ?? TOPIC_BY_EN.get(keyOf(phrase));
    if (topic) return interleave([[phrase], topic.en, topic.pt.map(bare)]);
    const english = translate(phrase, "en") ?? [];
    return interleave([[phrase], english]);
  }
  const { role, name, activity, rest, english } = split;
  if (english) {
    const inPortuguese = rest ? translate(rest, "pt") : [""];
    const spellings = (TOPIC_BY_EN.get(keyOf(rest))?.en ?? []).map((x) => join(x, name));
    const others = rest && !activity ? role.en.map((x) => join(rest, x)) : [];
    const names = activity ? [role.activity.pt[0], role.pt[0]] : role.pt.slice(0, 2);
    return interleave([[phrase, ...spellings, ...others], (inPortuguese ?? []).flatMap((x) => names.flatMap((r) => (r ? [join(r, agreeing(r, x))] : [])))]);
  }
  const typed = join(name, rest);
  const portuguese = [...role.pt.slice(0, 4).map((r) => join(r, agreeing(r, rest))), ...synonyms(rest).slice(0, 2).map((x) => join(activity ? name : role.pt[0]!, x))];
  const heads = rest ? role.en : (ALONE[role.en[0]!] ?? role.en);
  const translated = ((rest ? translate(rest, "en") : [""]) ?? []).flatMap((x) => [...(activity ? role.activity.en : []), ...heads].map((h) => join(x, h)));
  return interleave([[typed], translated, portuguese]);
}
