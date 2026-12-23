/** Assuntos dos avisos, os canais por onde eles saem e o que vale enquanto a pessoa não escolhe. Sem acesso ao banco: a tela também usa. */

export type NotificationType = "security" | "system" | "profile" | "resume" | "opportunity" | "operation" | "source" | "ai" | "application" | "event";

export const CHANNELS = ["push", "email", "telegram"] as const;
export type Channel = (typeof CHANNELS)[number];
export const isChannel = (v: unknown): v is Channel => typeof v === "string" && (CHANNELS as readonly string[]).includes(v);

export const CHANNEL_LABELS: Record<Channel, string> = { push: "Celular", email: "E-mail", telegram: "Telegram" };

export const NOTICE_GROUPS = { jobs: "Vagas e buscas", applications: "Candidaturas", events: "Eventos", account: "Conta" } as const;

interface NoticeKindInfo {
  type: NotificationType;
  group: keyof typeof NOTICE_GROUPS;
  label: string;
  help?: string;
  defaults: readonly Channel[];
  /** Perde o sentido se esperar: sai mesmo no horário de silêncio e fora do resumo por e-mail. */
  urgent?: boolean;
  /** Vale para a conta inteira: não muda de perfil para perfil. */
  account?: boolean;
  /** Já nasce no horário do resumo diário: não espera o do dia seguinte. */
  daily?: boolean;
  /** Depois destas horas, o aviso que não saiu perdeu a graça e é descartado. */
  hours: number;
}

const ALL = CHANNELS;

export const NOTICE_KINDS = {
  new_jobs: { type: "opportunity", group: "jobs", label: "Vagas novas", help: "Quando uma operação encontra vagas que combinam.", defaults: ALL, hours: 48 },
  operation_paused: { type: "operation", group: "jobs", label: "Buscas e envios em pausa", help: "Quando o Farol para alguma coisa sozinho, com o motivo.", defaults: ALL, hours: 72 },
  source_down: { type: "source", group: "jobs", label: "Fonte fora do ar", help: "Uma fonte das suas operações que não responde há mais de um dia.", defaults: ["email"], hours: 72 },
  search_report: { type: "operation", group: "jobs", label: "Relatório diário das buscas", help: "Só quando ele está ligado, em Horários.", defaults: ALL, account: true, daily: true, hours: 24 },
  application_ready: { type: "application", group: "applications", label: "Candidatura esperando aprovação", defaults: ALL, hours: 72 },
  interview: { type: "application", group: "applications", label: "Entrevista chegando", defaults: ALL, urgent: true, hours: 12 },
  company_reply: { type: "application", group: "applications", label: "Resposta de uma empresa", help: "Um e-mail que parece falar de uma candidatura, para você conferir.", defaults: ALL, hours: 72 },
  send_error: { type: "application", group: "applications", label: "Problema no envio", defaults: ALL, hours: 72 },
  application_reminder: { type: "application", group: "applications", label: "Lembretes de candidatura", help: "Tarefas e candidaturas sem resposta.", defaults: ALL, hours: 48 },
  application_sent: { type: "application", group: "applications", label: "Candidatura enviada", defaults: ["email"], hours: 48 },
  application_closed: { type: "application", group: "applications", label: "Vaga encerrada antes do envio", defaults: ["email"], hours: 72 },
  event_reminder: { type: "event", group: "events", label: "Evento ou inscrição chegando", defaults: ALL, urgent: true, hours: 12 },
  event_change: { type: "event", group: "events", label: "Mudança num evento salvo", help: "Cancelamento, adiamento ou troca de data, horário ou lugar.", defaults: ALL, hours: 48 },
  new_events: { type: "event", group: "events", label: "Eventos novos", defaults: ["email"], hours: 72 },
  security: { type: "security", group: "account", label: "Segurança da conta", help: "Entrada nova, troca de senha e verificação em duas etapas.", defaults: ALL, urgent: true, account: true, hours: 48 },
  connection: { type: "system", group: "account", label: "Conexão com problema", help: "Um aparelho, um canal, uma agenda, uma caixa de e-mail ou uma chave que parou e precisa de você.", defaults: ALL, account: true, hours: 72 },
  ai_limit: { type: "ai", group: "account", label: "Limite de IA atingido", defaults: ["email"], account: true, hours: 48 },
} as const satisfies Record<string, NoticeKindInfo>;

export type OutsideKind = keyof typeof NOTICE_KINDS;
/** Avisos de rotina da conta e do perfil: ficam só dentro do Farol. */
export type InsideKind = "system" | "profile" | "resume";
export type NoticeKind = OutsideKind | InsideKind;

export const OUTSIDE_KINDS = Object.keys(NOTICE_KINDS) as OutsideKind[];
export const noticeInfo = (kind: string | null | undefined): NoticeKindInfo | null => (kind && kind in NOTICE_KINDS ? NOTICE_KINDS[kind as OutsideKind] : null);
export const typeOf = (kind: NoticeKind): NotificationType => noticeInfo(kind)?.type ?? (kind as InsideKind);

/** O que a pessoa escolheu: por assunto, os canais. O que não está aqui segue o padrão do catálogo. */
export type Choices = Partial<Record<OutsideKind, Channel[]>>;

/** Lê a escolha guardada, ignorando assuntos e canais que não existem mais. */
export function parseChoices(json: unknown): Choices {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  const out: Choices = {};
  for (const kind of OUTSIDE_KINDS) {
    const value = (json as Record<string, unknown>)[kind];
    if (Array.isArray(value)) out[kind] = CHANNELS.filter((c) => value.includes(c));
  }
  return out;
}

/** Canais de um assunto: a escolha do perfil, senão a da conta, senão o padrão. */
export function channelsFor(kind: OutsideKind, account: Choices, profile?: Choices | null): readonly Channel[] {
  const info: NoticeKindInfo = NOTICE_KINDS[kind];
  return (info.account ? undefined : profile?.[kind]) ?? account[kind] ?? info.defaults;
}
