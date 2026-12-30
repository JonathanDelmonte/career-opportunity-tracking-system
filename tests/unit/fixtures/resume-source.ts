import type { ResumeSource } from "@/modules/resumes/model";

/** Perfil fictício com um pouco de tudo o que um currículo do Farol mostra. */

export const month = (value: string) => new Date(`${value}-01T00:00:00Z`);
export const job = { projectName: null, client: null, location: null, url: null, repositoryUrl: null, translations: null, endDate: null, isCurrent: false, description: null, highlights: [], technologies: [] };
export const school = { currentPeriod: null, countryCode: "BR", description: null, highlights: [], translations: null };
export const course = { workloadHours: null, credentialUrl: null, description: null, translations: null };
export const skill = (name: string, category: string, group: string, status = "PRACTICED") => ({ id: `s-${name}`, name, category, group, status, level: null });

export const RESUME_SOURCE: ResumeSource = {
  primaryLanguage: "pt-BR",
  personal: {
    fullName: "Ana Beatriz Teste",
    birthDate: new Date("2001-04-12T00:00:00Z"),
    countryOfResidence: "BR",
    state: "SP",
    city: "São Paulo",
    contactEmail: "ana@example.com",
    phone: "(11) 98888-0000",
    linkedinUrl: "https://www.linkedin.com/in/ana-teste-farol",
    githubUrl: "https://github.com/ana-teste-farol",
    portfolioUrl: null,
    websiteUrl: "https://ana.example.com",
    headline: "Desenvolvedora web em formação",
    summary: "Estudante de Ciência da Computação com estágio em desenvolvimento web. Gosta de interfaces simples, acessíveis e bem testadas.",
    translations: null,
  },
  nationalities: [],
  workAuthorizations: [],
  experiences: [
    {
      ...job, id: "e1", type: "INTERNSHIP", title: "Estagiária de Desenvolvimento", organization: "Empresa Exemplo Ltda", location: "São Paulo, SP", startDate: month("2025-03"), isCurrent: true,
      description: "Desenvolvimento de telas internas em React e TypeScript com revisão de código da equipe.",
      highlights: ["Criei componentes reutilizáveis de formulário em React", "Escrevi testes automatizados para telas de cadastro"],
      technologies: ["React", "TypeScript", "Git"],
    },
    {
      ...job, id: "e2", type: "FREELANCE", title: "Desenvolvedora Web Freelancer", organization: "Autônoma", projectName: "Site de Reservas", client: "Pousada Modelo", startDate: month("2024-01"), endDate: month("2024-08"),
      highlights: ["Entreguei o site com reservas e pagamento por Pix"],
      technologies: ["Next.js", "PostgreSQL"],
      url: "https://pousada.example.com",
    },
    { ...job, id: "e3", type: "EMPLOYMENT", title: "Atendente", organization: "Padaria Modelo", startDate: month("2022-01"), endDate: month("2023-06"), description: "Atendimento ao público e fechamento de caixa." },
    {
      ...job, id: "e4", type: "VOLUNTEER", title: "Monitora de Informática", organization: "Biblioteca Comunitária Exemplo", startDate: month("2023-02"), endDate: month("2024-12"),
      description: "Apoio a pessoas da comunidade no uso de computadores e planilhas.",
      highlights: ["Organizei oficinas semanais de informática básica"],
      technologies: ["Excel"],
    },
    { ...job, id: "e5", type: "EXTRACURRICULAR", title: "Representante de turma", organization: "Universidade Exemplo", startDate: month("2024-02"), endDate: month("2024-12"), description: "Ponte entre os alunos e a coordenação do curso." },
  ],
  educations: [
    {
      ...school, id: "f1", institution: "Universidade Exemplo", level: "GRADUACAO", degree: "Bacharelado", course: "Ciência da Computação", status: "IN_PROGRESS", currentPeriod: "5º semestre",
      startDate: month("2023-02"), endDate: month("2027-12"), city: "São Paulo", state: "SP",
    },
    { ...school, id: "f2", institution: "Escola Técnica Modelo", level: "TECNICO", degree: "Técnico", course: "Informática", status: "COMPLETED", startDate: month("2020-02"), endDate: month("2022-12"), city: "Campinas", state: "SP" },
  ],
  projects: [
    {
      id: "p1", name: "Farolete", role: "Desenvolvedora", url: "https://farolete.example.com", repositoryUrl: "https://github.com/ana-teste-farol/farolete", startDate: month("2024-06"), endDate: null, isOngoing: true, isLive: true,
      description: "Aplicação web para organizar listas de estudo, com API em Node.js e banco PostgreSQL.",
      highlights: ["API REST em Node.js com autenticação", "Interface em React com TypeScript"],
      technologies: ["Node.js", "PostgreSQL", "React", "TypeScript"],
      translations: null,
    },
    {
      id: "p2", name: "Mapa de Hortas", role: null, url: null, repositoryUrl: "https://github.com/ana-teste-farol/hortas", startDate: month("2023-03"), endDate: month("2023-11"), isOngoing: false, isLive: false,
      description: "Mapa colaborativo das hortas comunitárias do bairro.",
      highlights: [],
      technologies: ["Leaflet", "JavaScript"],
      translations: null,
    },
  ],
  certifications: [
    { ...course, id: "c1", kind: "COURSE", name: "JavaScript Moderno", issuer: "Escola Digital Exemplo", issueDate: month("2024-05"), workloadHours: 40, credentialUrl: "https://escola.example.com/c/1" },
    { ...course, id: "c2", kind: "COURSE", name: "Banco de Dados com SQL", issuer: "Escola Digital Exemplo", issueDate: month("2024-08"), workloadHours: 20, credentialUrl: "https://escola.example.com/c/2" },
    { ...course, id: "c3", kind: "CERTIFICATION", name: "Fundamentos de Nuvem", issuer: "Instituto Nuvem", issueDate: month("2025-02"), credentialUrl: "https://nuvem.example.com/v/9" },
    { ...course, id: "c4", kind: "COMPETITION", name: "Maratona de Programação", issuer: "Universidade Exemplo", issueDate: month("2024-10"), description: "3º lugar entre 40 equipes" },
  ],
  skills: [
    skill("React", "TECHNOLOGY", "Front-end"),
    skill("TypeScript", "TECHNOLOGY", "Front-end", "PROVEN"),
    skill("Node.js", "TECHNOLOGY", "Back-end"),
    skill("SQL", "TECHNOLOGY", "Back-end"),
    skill("Git", "TOOL", "Ferramentas"),
    skill("Docker", "TOOL", "Ferramentas", "LEARNING"),
  ],
  languages: [
    { id: "l1", language: "pt", level: "NATIVE", certificate: null },
    { id: "l2", language: "en", level: "B1", certificate: null },
    { id: "l3", language: "es", level: "A2", certificate: null },
  ],
};
