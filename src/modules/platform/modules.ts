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
    summary: "Perfis independentes, currículos editáveis, importação de PDF e Word, download em PDF e Word e documentos criptografados.",
  },
  {
    key: "opportunities",
    title: "Descoberta de oportunidades",
    href: "/oportunidades",
    phase: 2,
    status: "available",
    statusLine: "Vagas de APIs públicas e quadros oficiais",
    summary:
      "Vagas de Remotive, Arbeitnow, Himalayas, Adzuna, Jooble e quadros oficiais de empresas (Greenhouse, Lever, Ashby), sem duplicatas, com a elegibilidade de cada perfil e o motivo de cada ponto.",
  },
  {
    key: "operations",
    title: "Operações de busca",
    href: "/operacoes",
    phase: 2,
    status: "available",
    statusLine: "Buscas automáticas de vagas e de eventos",
    summary:
      "Buscas de vagas e de eventos por perfil, com fontes, filtros e execução automática (vagas a cada 30 minutos, eventos de 6 em 6 horas a uma vez por semana), histórico e aviso quando uma busca não cobriu todas as fontes.",
  },
  {
    key: "ai",
    title: "Análise com IA",
    href: "/configuracoes/provedores-ia",
    phase: 3,
    status: "available",
    statusLine: "Com a sua chave, inclusive gratuita",
    summary:
      "Compatibilidade explicável com cada vaga, currículos personalizados, cartas, termos de busca alternativos e banco de respostas, sempre a partir dos dados reais do perfil e conferidos por um verificador de fidelidade.",
  },
  {
    key: "applications",
    title: "Candidaturas",
    href: "/candidaturas",
    phase: 4,
    status: "available",
    statusLine: "Extensão, Gmail e acompanhamento",
    summary:
      "O Farol prepara currículo, carta e respostas, preenche o formulário oficial pela extensão do navegador ou envia pelo seu Gmail e acompanha cada etapa. Nada sai sem a sua aprovação ou fora das regras que você definir, e CAPTCHA, login e testes continuam com você.",
  },
  {
    key: "events",
    title: "Eventos e calendário",
    href: "/eventos",
    phase: 5,
    status: "available",
    statusLine: "Listas e agendas públicas, com lembretes",
    summary:
      "Eventos de listas e agendas públicas, registrados por link ou achados na web com a sua chave, com categorias, filtros de lugar, calendário, lembretes e avisos de mudança. O calendário pode ser assinado no Google Agenda, no Outlook e no celular.",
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
