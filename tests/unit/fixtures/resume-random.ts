import type { ResumeSource } from "@/modules/resumes/model";
import { course, job, month, RESUME_SOURCE, school, skill } from "./resume-source";

/**
 * Perfis fictícios sorteados, sempre os mesmos para o mesmo número: cada combinação de cargo, empresa, cidade, datas e
 * tecnologias que um currículo pode ter, com e sem cada campo.
 */

const TITLES = [
  "Auxiliar Administrativo", "Vendedora", "Enfermeira", "Professor de Matemática", "Jovem Aprendiz", "Analista de Marketing Jr", "Motorista", "Estagiário de Direito", "Operador de Caixa", "Garçom",
  "Técnico em Enfermagem", "Social Media", "Desenvolvedor Full Stack", "Babá", "Gerente de Loja", "Fotógrafa", "Product Manager", "Pedreiro", "Cabeleireira", "Costureira", "DJ",
  "Eletricista Predial", "Psicóloga Clínica", "Professora de Educação Infantil", "Chef de Cozinha", "Barista", "Tradutora Freelancer", "Líder de Produção", "Modelo Fotográfica", "UX Writer", "Growth Hacker",
];
const ORGANIZATIONS = [
  "Supermercado Bom Dia", "Clínica Vida Plena", "Escola Municipal Monteiro Lobato", "Magalu", "Nubank", "Loja Aurora", "Prefeitura de Contagem", "Hospital São Lucas", "Construtora Horizonte S.A.", "Autônoma", "Freelancer",
  "ONG Mãos Dadas", "Studio Pixel", "Tech for All", "Banco do Brasil", "Família Teixeira", "Mercado Livre", "Escritório Lima & Costa Advogados", "Hotel Beira-Mar", "iFood", "3M", "Transportes Rápido Sul Ltda.", "Vale", "XP",
  "Barbearia do Zé", "TV Cidade", "Gráfica Impressa S/A", "Santa Casa de Misericórdia", "Dona Maria Doces", "Ministério da Saúde", "Por conta própria", "Startup Verde", "Condomínio Jardim das Flores", "Rádio FM Litoral",
];
const INNER_PROJECTS = ["Site de Reservas", "Nova identidade visual", "Sistema de Estoque", "Campanha de Natal", "Reforma da praça", "Livro de receitas", "Portal do Aluno", "Rebranding 2024", "Loja virtual"];
const CLIENTS = ["Pousada Modelo", "João da Silva ME", "Associação de Moradores", "Prefeitura de Betim", "Dr. Paulo Mendes"];
const PLACES = ["São Paulo, SP", "Belo Horizonte/MG", "Lisboa, Portugal", "Rio de Janeiro", "Contagem", "Campinas - SP", "Zona Leste, São Paulo - SP", "Uberlândia - MG", "Buenos Aires, Argentina"];
const TECHNOLOGIES = [["React", "TypeScript", "Git"], ["Excel"], ["Word", "Excel"], ["Canva"], ["SAP"], ["AutoCAD", "Revit"], ["Trello"], ["Node.js", "PostgreSQL", "Docker"], ["Totvs Protheus"], ["Go", "gRPC", "Kubernetes"], ["C#", ".NET", "Azure"], ["SolidWorks"]];
const DESCRIPTIONS = [
  "Atendimento ao público e fechamento de caixa.",
  "Responsável pela organização do estoque e pela reposição das prateleiras",
  "Apoio à equipe de enfermagem no cuidado com os pacientes, na triagem e no registro dos atendimentos do dia, sempre com atenção aos protocolos de segurança da unidade.",
  "Cuidados com duas crianças, de 3 e 6 anos.",
  "Cortes, coloração e penteados para eventos",
  "Rotina de fechamento contábil mensal, conciliações e apuração de impostos (ICMS, ISS e PIS/COFINS).",
];
const HIGHLIGHTS = [
  "Aumentei as vendas da loja em 20% em seis meses",
  "Reduzi o tempo de atendimento de 15 para 8 minutos",
  "Criei planilhas de controle no Excel",
  "Prêmio de funcionária do mês em 2022",
  "Fui responsável pelo treinamento da equipe de São Paulo e do Rio de Janeiro",
  "Preparei relatórios mensais para a diretoria, com indicadores de vendas, estoque e satisfação dos clientes de todas as lojas da região",
];
const SCHOOLS: [string, string | null, string | null][] = [
  ["Universidade de São Paulo", "São Paulo", "SP"], ["PUC Minas", "Contagem", "MG"], ["SENAC São Paulo", null, null], ["Instituto Federal de São Paulo", "Barretos", "SP"], ["Estácio", "Rio de Janeiro", "RJ"], ["UNINTER", null, null],
  ["Mackenzie", "São Paulo", "SP"], ["ETEC Lauro Gomes", "São Bernardo do Campo", "SP"], ["UFMG", "Belo Horizonte", "MG"], ["Centro Universitário Una", null, null], ["Universidad de Buenos Aires", null, null],
];
const COURSES: [string, string, string][] = [
  ["GRADUACAO", "Bacharelado", "Administração"], ["GRADUACAO", "Licenciatura", "Letras – Português/Inglês"], ["TECNICO", "Técnico", "Enfermagem"], ["TECNOLOGO", "Tecnólogo", "Gestão de Recursos Humanos"],
  ["POS_GRADUACAO", "MBA", "Gestão de Projetos"], ["MESTRADO", "Mestrado", "Engenharia de Produção"], ["POS_GRADUACAO", "Especialização", "Direito do Trabalho"],
];
const CERTIFICATES = ["Excel Avançado", "Primeiros Socorros", "Atendimento ao Cliente", "Banco de Dados com SQL", "Libras Básico", "NR-10", "Curso de Confeitaria", "Scrum Fundamentals Certified", "NR-35 Trabalho em Altura", "Oratória", "Photoshop do Zero"];
const ISSUERS = ["SENAI", "Fundação Bradesco", "Coursera", "Escola Digital Exemplo", "Google", "Cruz Vermelha", "FGV", "Amazon Web Services", "Hospital Albert Einstein"];
const ACTIVITIES = ["Representante de turma", "Olimpíada Brasileira de Matemática", "Grêmio estudantil", "Time de vôlei da escola", "Coral da igreja", "Clube do livro"];
const PROJECTS = ["Farolete", "Mapa de Hortas", "Loja da Vó", "Calculadora de Horas", "SOS Pets", "Canal Mão na Massa", "Finanças em Casa"];
const SKILLS = [skill("React", "TECHNOLOGY", "Front-end"), skill("Excel", "TOOL", "Ferramentas"), skill("Canva", "TOOL", "Ferramentas"), skill("Trabalho em equipe", "SOFT", "Comportamentais"), skill("Alvenaria", "TECHNICAL", "Obra"), skill("Docker", "TOOL", "Ferramentas", "LEARNING")];
const NAMES = ["Carlos Eduardo de Souza", "Bia Ramos", "Antônio da Silva Júnior", "Zé Carlos Pereira", "Yasmin Al-Haddad"];
const HEADLINES = ["Vendedora com experiência em varejo", "Estudante de Direito", "Auxiliar administrativo | Atendimento", "Analista de dados | Power BI", null];
const SUMMARIES = ["Estudante em busca da primeira oportunidade. Aprende rápido e gosta de trabalhar em equipe.", "Vinte anos de obra, do alicerce ao acabamento. Referências de clientes disponíveis.", null];

/** O tipo de trabalho não sai no papel: a leitura o tira do cargo e da empresa. */
function kindOf(title: string, organization: string): string {
  if (/Estagi/.test(title)) return "INTERNSHIP";
  if (/Aprendiz/.test(title)) return "APPRENTICESHIP";
  return /Freelancer|Autônoma|Por conta própria/.test(`${title} ${organization}`) ? "FREELANCE" : "EMPLOYMENT";
}

/** Gerador congruente simples: o mesmo número dá sempre a mesma sequência. */
function dice(seed: number) {
  let state = seed * 7919 + 13;
  const random = () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  const some = <T>(from: readonly T[], max: number): T[] => {
    const left = [...from];
    return Array.from({ length: Math.floor(random() * (max + 1)) }, () => left.splice(Math.floor(random() * left.length), 1)[0]!);
  };
  return { random, pick, some, chance: (p: number) => random() < p };
}

export function randomResume(seed: number): ResumeSource {
  const { random, pick, some, chance } = dice(seed);
  const maybe = <T>(p: number, from: readonly T[]): T | null => (chance(p) ? pick(from) : null);

  const period = () => {
    const start = new Date(Date.UTC(2015 + Math.floor(random() * 10), Math.floor(random() * 12), 1));
    if (chance(0.25)) return { startDate: start, endDate: null, isCurrent: true };
    return { startDate: start, endDate: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1 + Math.floor(random() * 30), 1)), isCurrent: false };
  };
  const work = (id: string, isVolunteer: boolean) => {
    const [title, organization, projectName] = [pick(TITLES), pick(ORGANIZATIONS), maybe(0.25, INNER_PROJECTS)];
    return {
      ...job, id, type: isVolunteer ? "VOLUNTEER" : kindOf(title, organization), title, organization, projectName, ...period(),
      client: projectName ? maybe(0.6, CLIENTS) : null, location: maybe(0.45, PLACES), url: chance(0.15) ? "https://exemplo.example.com" : null,
      description: maybe(0.55, DESCRIPTIONS), highlights: some(HIGHLIGHTS, 3), technologies: maybe(0.5, TECHNOLOGIES) ?? [],
    };
  };

  return {
    ...RESUME_SOURCE,
    personal: { ...RESUME_SOURCE.personal!, fullName: pick(NAMES), headline: pick(HEADLINES), summary: pick(SUMMARIES), linkedinUrl: chance(0.5) ? "https://www.linkedin.com/in/pessoa-teste" : null, githubUrl: null, websiteUrl: null },
    experiences: [
      ...Array.from({ length: Math.floor(random() * 5) }, (_, i) => work(`e${i}`, false)),
      ...Array.from({ length: Math.floor(random() * 3) }, (_, i) => work(`v${i}`, true)),
      ...some(ACTIVITIES, 2).map((title, i) => ({ ...job, id: `a${i}`, type: "EXTRACURRICULAR", title, organization: pick(ORGANIZATIONS), ...period(), description: pick(DESCRIPTIONS) })),
    ],
    educations: some(SCHOOLS, 3).map(([institution, city, state], i) => {
      const [level, degree, name] = pick(COURSES);
      const isStudying = i === 0 && chance(0.5);
      const year = 2015 + Math.floor(random() * 8);
      return {
        ...school, id: `f${i}`, institution, level, degree, course: name, city, state, status: isStudying ? "IN_PROGRESS" : "COMPLETED",
        currentPeriod: isStudying ? maybe(0.6, ["5º semestre", "3º ano", "2º período"]) : null, startDate: month(`${isStudying ? 2024 : year}-02`), endDate: month(`${isStudying ? 2028 : year + 3}-12`), description: maybe(0.2, ["Ênfase em gestão de pessoas."]),
      };
    }),
    projects: some(PROJECTS, 3).map((name, i) => {
      const { isCurrent, ...dates } = period();
      return {
        id: `p${i}`, name, role: maybe(0.4, ["Desenvolvedora", "Criador", "Coordenadora"]), url: chance(0.4) ? `https://projeto${i}.example.com` : null, repositoryUrl: chance(0.4) ? `https://github.com/teste/projeto${i}` : null, ...dates, isOngoing: isCurrent, isLive: chance(0.25),
        description: maybe(0.8, ["Projeto pessoal para organizar tarefas do dia a dia.", "Canal de vídeos sobre pequenos reparos, com mais de 50 publicações"]), highlights: some(["Interface simples e acessível", "Mais de 200 pessoas atendidas"], 2), technologies: maybe(0.7, TECHNOLOGIES) ?? [], translations: null,
      };
    }),
    certifications: some(CERTIFICATES, 5).map((name, i) => ({
      ...course, id: `c${i}`, kind: "COURSE", name, issuer: maybe(0.85, ISSUERS), issueDate: chance(0.8) ? month(`202${Math.floor(random() * 6)}-0${1 + Math.floor(random() * 9)}`) : null,
      workloadHours: maybe(0.3, [40]), credentialUrl: chance(0.4) ? `https://certificados.example.com/${i}` : null,
    })),
    skills: some(SKILLS, 6),
  };
}
