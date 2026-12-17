// Catálogo dos módulos da plataforma e do estado real de cada um. É a fonte única usada pelo
// painel e pelas páginas de módulos ainda não liberados: nada aparece como disponível antes
// de existir de fato.

export type ModuleStatus = "available" | "planned";

export interface PlatformModule {
  key: string;
  title: string;
  href: string;
  phase: number;
  status: ModuleStatus;
  /** O que o módulo faz (ou fará). */
  summary: string;
  /** Estado atual em poucas palavras (painel). */
  statusLine: string;
  /** O que ainda falta para usar — só para módulos não liberados. */
  pending?: string;
  /** O que já é possível fazer hoje para se preparar: uma seção do perfil ativo ou uma página. */
  prepare?: ({ label: string; section: string } | { label: string; href: string })[];
}

export const PLATFORM_MODULES: PlatformModule[] = [
  {
    key: "profiles",
    title: "Perfis, currículos e documentos",
    href: "/perfis",
    phase: 1,
    status: "available",
    statusLine: "Em uso",
    summary: "Perfis independentes, currículo mestre editável, importação de PDF/DOCX, exportação em PDF e DOCX e documentos criptografados.",
  },
  {
    key: "opportunities",
    title: "Descoberta de oportunidades",
    href: "/oportunidades",
    phase: 2,
    status: "planned",
    statusLine: "Nenhuma fonte conectada",
    summary:
      "Busca em APIs públicas e fontes oficiais de vagas, estágios, programas de aprendizagem, bolsas e intercâmbios, com deduplicação e verificação de elegibilidade por perfil.",
    pending: "Nenhuma fonte de oportunidades está conectada ainda. Nenhum resultado é exibido até que uma fonte real esteja ativa.",
    prepare: [
      { label: "Preencher as preferências de oportunidades (áreas, cargos, modalidade)", section: "preferencias" },
      { label: "Revisar nacionalidades e autorizações de trabalho", section: "nacionalidades" },
    ],
  },
  {
    key: "operations",
    title: "Operações de busca",
    href: "/operacoes",
    phase: 2,
    status: "planned",
    statusLine: "Nenhuma busca em execução",
    summary:
      "Buscas agendadas por perfil, com fontes, filtros e frequência definidos por você, histórico de execuções e aviso quando uma busca não cobriu todas as fontes.",
    pending: "As operações dependem das fontes da fase 2. Nenhuma busca automática está em execução.",
  },
  {
    key: "ai",
    title: "Análise com IA",
    href: "/configuracoes/provedores-ia",
    phase: 3,
    status: "planned",
    statusLine: "Nenhum provedor configurado",
    summary:
      "Compatibilidade com cada oportunidade, currículos personalizados e cartas de apresentação, sempre a partir dos dados reais do perfil, sem inventar experiências ou qualificações.",
    pending:
      "Exige a chave de API de um provedor (assinaturas de chat não incluem créditos de API). Nenhum provedor está configurado e nenhuma chamada de IA é feita.",
    prepare: [
      { label: "Escrever as instruções permanentes que a IA deverá seguir", section: "instrucoes" },
      { label: "Marcar o que é comprovado, praticado ou em desenvolvimento nas competências", section: "competencias" },
    ],
  },
  {
    key: "applications",
    title: "Candidaturas",
    href: "/candidaturas",
    phase: 4,
    status: "planned",
    statusLine: "Ainda não liberado",
    summary:
      "Acompanhamento de cada candidatura (status, prazos, documentos enviados e respostas). Envios só com a sua confirmação, sem contornar CAPTCHA nem disparos em massa.",
    pending: "O módulo de candidaturas ainda não foi liberado.",
    prepare: [
      { label: "Manter o currículo mestre revisado", href: "/curriculos" },
      { label: "Guardar certificados e históricos em Documentos", href: "/documentos" },
    ],
  },
  {
    key: "events",
    title: "Eventos e desenvolvimento",
    href: "/eventos",
    phase: 5,
    status: "planned",
    statusLine: "Nenhuma fonte conectada",
    summary: "Hackathons, cursos, palestras, feiras e programas de desenvolvimento, com calendário e lembretes.",
    pending: "Nenhuma fonte de eventos está conectada ainda.",
    prepare: [{ label: "Cadastrar as competências que você quer desenvolver", section: "competencias" }],
  },
  {
    key: "intelligence",
    title: "Inteligência de mercado",
    href: "/inteligencia",
    phase: 6,
    status: "planned",
    statusLine: "Sem dados coletados",
    summary: "Tendências de competências, demanda por área e informações por país, calculadas a partir das oportunidades coletadas.",
    pending: "Depende de oportunidades coletadas nas fases 2 a 4; sem dados reais, nenhum indicador é exibido.",
  },
];

export function moduleByKey(key: string): PlatformModule {
  const m = PLATFORM_MODULES.find((x) => x.key === key);
  if (!m) throw new Error(`Módulo desconhecido: ${key}`);
  return m;
}
