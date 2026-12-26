import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { Prisma } from "@/generated/prisma/client";

export type AuditAction =
  | "auth.register"
  | "auth.register.invite_failed"
  | "auth.login"
  | "auth.login.failed"
  | "auth.login.locked"
  | "auth.logout"
  | "auth.2fa.challenge.failed"
  | "auth.2fa.enable"
  | "auth.2fa.disable"
  | "auth.2fa.recovery_used"
  | "auth.password.change"
  | "auth.admin_reset"
  | "auth.session.revoke"
  | "auth.session.revoke_others"
  | "profile.create"
  | "profile.update"
  | "profile.delete"
  | "profile.activate"
  | "profile.item.create"
  | "profile.item.update"
  | "profile.item.delete"
  | "profile.guardian_consent"
  | "resume.create"
  | "resume.update"
  | "resume.delete"
  | "resume.duplicate"
  | "resume.export"
  | "resume.snapshot"
  | "resume.import.parse"
  | "resume.import.apply"
  | "document.upload"
  | "document.update"
  | "document.download"
  | "document.delete"
  | "account.export"
  | "account.delete"
  | "consent.privacy_policy.accept"
  | "consent.automated_search.grant"
  | "consent.automated_search.revoke"
  | "consent.email_alerts.grant"
  | "consent.email_alerts.revoke"
  | "operation.create"
  | "operation.update"
  | "operation.delete"
  | "operation.duplicate"
  | "operation.pause"
  | "operation.resume"
  | "operation.run"
  | "source.credential.save"
  | "source.credential.update"
  | "source.credential.delete"
  | "opportunity.status"
  | "opportunity.link.register"
  | "opportunity.ad_text.save"
  | "opportunity.ad_text.remove"
  | "alerts.token.create"
  | "alerts.token.revoke"
  | "consent.ai_processing.grant"
  | "consent.ai_processing.revoke"
  | "ai.credential.save"
  | "ai.credential.update"
  | "ai.credential.delete"
  | "ai.credential.pause"
  | "ai.credential.resume"
  | "ai.provider.order"
  | "ai.settings.update"
  | "ai.task.create"
  | "ai.task.cancel"
  | "ai.letter.update"
  | "ai.letter.delete"
  | "ai.letter.export"
  | "ai.answer.create"
  | "ai.answer.update"
  | "ai.answer.delete"
  | "consent.browser_extension.grant"
  | "consent.browser_extension.revoke"
  | "consent.email_sending.grant"
  | "consent.email_sending.revoke"
  | "consent.automation.grant"
  | "consent.automation.revoke"
  | "application.create"
  | "application.update"
  | "application.stage"
  | "application.approve"
  | "application.unapprove"
  | "application.sent"
  | "application.delete"
  | "application.file.download"
  | "application.settings.update"
  | "application.pause"
  | "application.resume"
  | "extension.connect"
  | "extension.disconnect"
  | "email_sender.save"
  | "email_sender.test"
  | "email_sender.delete"
  | "event.save"
  | "event.update"
  | "event.unsave"
  | "event.create"
  | "event.link.register"
  | "event.edit"
  | "event.delete"
  | "event.web_search"
  | "agenda.follow"
  | "agenda.unfollow"
  | "calendar.settings.update"
  | "calendar.export"
  | "calendar.feed.create"
  | "calendar.feed.update"
  | "calendar.feed.revoke"
  | `consent.calendar_${"google" | "microsoft"}.${"grant" | "revoke"}`
  | "oauth.app.save"
  | "oauth.app.remove"
  | "calendar.sync.connect"
  | "calendar.sync.update"
  | "calendar.sync.recreate"
  | "calendar.sync.disconnect"
  | `consent.mailbox_${"google" | "microsoft"}.${"grant" | "revoke"}`
  | "mailbox.connect"
  | "mailbox.disconnect"
  | "reply.paste"
  | "reply.confirm"
  | "reply.dismiss"
  | "reply.erase"
  | "market.weights.update"
  | "market.occupation.update"
  | "market.report.create"
  | "market.report.delete"
  | "market.report.export"
  | `consent.notice_${"push" | "email" | "telegram"}.${"grant" | "revoke"}`
  | "notice.device.add"
  | "notice.device.remove"
  | "notice.telegram.connect"
  | "notice.telegram.link"
  | "notice.email.connect"
  | "notice.settings.update"
  | "notice.test";

export interface RequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditEntry extends RequestMeta {
  action: AuditAction;
  userId?: string | null;
  profileId?: string | null;
  entityType?: string;
  entityId?: string;
  subject?: string;
  metadata?: Prisma.InputJsonValue;
}

/** Registra uma ação no histórico de auditoria. Falhas de auditoria nunca derrubam a operação principal. */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action: entry.action,
        userId: entry.userId ?? null,
        profileId: entry.profileId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId,
        subject: entry.subject,
        metadata: entry.metadata,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent?.slice(0, 400) ?? null,
      },
    });
  } catch (err) {
    logger.error({ err, action: entry.action }, "falha ao gravar auditoria");
  }
}

export const ACTION_LABELS: Record<AuditAction, string> = {
  "auth.register": "Conta criada",
  "auth.register.invite_failed": "Código de convite inválido no cadastro",
  "auth.login": "Login realizado",
  "auth.login.failed": "Tentativa de login falhou",
  "auth.login.locked": "Login bloqueado temporariamente",
  "auth.logout": "Logout",
  "auth.2fa.challenge.failed": "Código de verificação incorreto",
  "auth.2fa.enable": "Verificação em duas etapas ativada",
  "auth.2fa.disable": "Verificação em duas etapas desativada",
  "auth.2fa.recovery_used": "Código de recuperação utilizado",
  "auth.password.change": "Senha alterada",
  "auth.admin_reset": "Acesso redefinido pelo administrador",
  "auth.session.revoke": "Sessão encerrada",
  "auth.session.revoke_others": "Outras sessões encerradas",
  "profile.create": "Perfil criado",
  "profile.update": "Perfil atualizado",
  "profile.delete": "Perfil excluído",
  "profile.activate": "Perfil ativo alterado",
  "profile.item.create": "Item adicionado ao perfil",
  "profile.item.update": "Item do perfil atualizado",
  "profile.item.delete": "Item removido do perfil",
  "profile.guardian_consent": "Autorização do responsável registrada",
  "resume.create": "Currículo criado",
  "resume.update": "Currículo atualizado",
  "resume.delete": "Currículo excluído",
  "resume.duplicate": "Currículo duplicado",
  "resume.export": "Currículo exportado",
  "resume.snapshot": "Versão de currículo salva",
  "resume.import.parse": "Currículo importado para revisão",
  "resume.import.apply": "Dados importados aplicados ao perfil",
  "document.upload": "Documento enviado",
  "document.update": "Documento editado",
  "document.download": "Documento baixado",
  "document.delete": "Documento excluído",
  "account.export": "Dados exportados",
  "account.delete": "Conta excluída",
  "consent.privacy_policy.accept": "Política de privacidade aceita",
  "consent.automated_search.grant": "Buscas automáticas autorizadas",
  "consent.automated_search.revoke": "Autorização de buscas automáticas revogada",
  "consent.email_alerts.grant": "Recebimento de alertas por e-mail autorizado",
  "consent.email_alerts.revoke": "Recebimento de alertas por e-mail revogado",
  "operation.create": "Operação de busca criada",
  "operation.update": "Operação de busca editada",
  "operation.delete": "Operação de busca excluída",
  "operation.duplicate": "Operação de busca duplicada",
  "operation.pause": "Operação de busca pausada",
  "operation.resume": "Operação de busca retomada",
  "operation.run": "Busca executada manualmente",
  "source.credential.save": "Chave de API de fonte cadastrada",
  "source.credential.update": "Limite de fonte alterado",
  "source.credential.delete": "Chave de API de fonte removida",
  "opportunity.status": "Vaga salva ou descartada",
  "opportunity.link.register": "Vaga registrada por link",
  "opportunity.ad_text.save": "Texto completo da vaga colado",
  "opportunity.ad_text.remove": "Texto colado da vaga apagado",
  "alerts.token.create": "Endereço de alertas por e-mail gerado",
  "alerts.token.revoke": "Endereço de alertas por e-mail revogado",
  "consent.ai_processing.grant": "Uso de IA autorizado",
  "consent.ai_processing.revoke": "Autorização de uso de IA revogada",
  "ai.credential.save": "Provedor de IA cadastrado",
  "ai.credential.update": "Ajustes de provedor de IA alterados",
  "ai.credential.delete": "Provedor de IA removido",
  "ai.credential.pause": "Provedor de IA pausado",
  "ai.credential.resume": "Provedor de IA de volta ao uso",
  "ai.provider.order": "Ordem dos provedores de IA alterada",
  "ai.settings.update": "Preferências de IA alteradas",
  "ai.task.create": "Tarefa de IA pedida",
  "ai.task.cancel": "Tarefa de IA cancelada",
  "ai.letter.update": "Carta de apresentação editada",
  "ai.letter.delete": "Carta de apresentação excluída",
  "ai.letter.export": "Carta de apresentação baixada",
  "ai.answer.create": "Resposta adicionada ao banco",
  "ai.answer.update": "Resposta do banco editada",
  "ai.answer.delete": "Resposta removida do banco",
  "consent.browser_extension.grant": "Uso da extensão do navegador autorizado",
  "consent.browser_extension.revoke": "Autorização da extensão do navegador revogada",
  "consent.email_sending.grant": "Envio de candidaturas pelo Gmail autorizado",
  "consent.email_sending.revoke": "Autorização de envio pelo Gmail revogada",
  "consent.automation.grant": "Modo automático de candidaturas autorizado",
  "consent.automation.revoke": "Autorização do modo automático revogada",
  "application.create": "Candidatura criada",
  "application.update": "Candidatura editada",
  "application.stage": "Etapa da candidatura alterada",
  "application.approve": "Candidatura aprovada para envio",
  "application.unapprove": "Candidatura retirada da fila",
  "application.sent": "Candidatura enviada",
  "application.delete": "Candidatura excluída",
  "application.file.download": "Arquivo de candidatura baixado",
  "application.settings.update": "Limites e modo automático alterados",
  "application.pause": "Envios colocados em pausa",
  "application.resume": "Envios retomados",
  "extension.connect": "Extensão do navegador conectada",
  "extension.disconnect": "Extensão do navegador desconectada",
  "email_sender.save": "Envio pelo Gmail configurado",
  "email_sender.test": "Envio pelo Gmail testado",
  "email_sender.delete": "Envio pelo Gmail removido",
  "event.save": "Evento salvo",
  "event.update": "Evento salvo alterado",
  "event.unsave": "Evento removido dos salvos",
  "event.create": "Evento cadastrado",
  "event.link.register": "Evento registrado por link",
  "event.edit": "Evento editado",
  "event.delete": "Evento excluído",
  "event.web_search": "Busca de eventos na web",
  "agenda.follow": "Agenda de eventos acompanhada",
  "agenda.unfollow": "Agenda de eventos removida",
  "calendar.settings.update": "Lembretes de eventos alterados",
  "calendar.export": "Eventos baixados para o calendário",
  "calendar.feed.create": "Endereço do calendário gerado",
  "calendar.feed.update": "Conteúdo do calendário assinado alterado",
  "calendar.feed.revoke": "Endereço do calendário desativado",
  "consent.calendar_google.grant": "Gravação no Google Agenda autorizada",
  "consent.calendar_google.revoke": "Autorização do Google Agenda revogada",
  "consent.calendar_microsoft.grant": "Gravação no Outlook autorizada",
  "consent.calendar_microsoft.revoke": "Autorização do Outlook revogada",
  "oauth.app.save": "Aplicativo de login cadastrado",
  "oauth.app.remove": "Aplicativo de login removido",
  "calendar.sync.connect": "Agenda conectada",
  "calendar.sync.update": "O que vai para a agenda alterado",
  "calendar.sync.recreate": "Calendário criado de novo na agenda",
  "calendar.sync.disconnect": "Agenda desconectada",
  "consent.mailbox_google.grant": "Respostas das empresas no Gmail autorizadas",
  "consent.mailbox_google.revoke": "Autorização das respostas no Gmail revogada",
  "consent.mailbox_microsoft.grant": "Respostas das empresas no Outlook autorizadas",
  "consent.mailbox_microsoft.revoke": "Autorização das respostas no Outlook revogada",
  "mailbox.connect": "Caixa de e-mail ligada",
  "mailbox.disconnect": "Caixa de e-mail desligada",
  "reply.paste": "E-mail de empresa colado",
  "reply.confirm": "Resposta de empresa confirmada",
  "reply.dismiss": "Mensagem descartada",
  "reply.erase": "Mensagem de empresa apagada",
  "market.weights.update": "Pesos do ranking de países alterados",
  "market.occupation.update": "Profissão das comparações alterada",
  "market.report.create": "Relatório de mercado criado",
  "market.report.delete": "Relatório de mercado excluído",
  "market.report.export": "Relatório de mercado baixado",
  "consent.notice_push.grant": "Avisos no celular e no computador autorizados",
  "consent.notice_push.revoke": "Avisos no celular e no computador desligados",
  "consent.notice_email.grant": "Avisos por e-mail autorizados",
  "consent.notice_email.revoke": "Avisos por e-mail desligados",
  "consent.notice_telegram.grant": "Avisos no Telegram autorizados",
  "consent.notice_telegram.revoke": "Avisos no Telegram desligados",
  "notice.device.add": "Aparelho ligado para receber avisos",
  "notice.device.remove": "Aparelho desligado dos avisos",
  "notice.telegram.connect": "Bot do Telegram cadastrado",
  "notice.telegram.link": "Conversa do Telegram ligada",
  "notice.email.connect": "Avisos por e-mail ligados",
  "notice.settings.update": "Avisos fora do Farol alterados",
  "notice.test": "Canal de avisos conferido",
};

export const ENTITY_LABELS: Record<string, string> = {
  education: "formação",
  experience: "experiência",
  skill: "competência",
  language: "idioma",
  project: "projeto",
  certification: "certificação/curso",
  nationality: "nacionalidade",
  workAuthorization: "autorização de trabalho",
  instruction: "instrução permanente",
  operation: "operação de busca",
  opportunity: "vaga",
  sourceCredential: "chave de fonte",
  alertInbox: "alertas por e-mail",
  aiCredential: "provedor de IA",
  aiTask: "tarefa de IA",
  coverLetter: "carta de apresentação",
  answer: "resposta",
  application: "candidatura",
  extension: "extensão do navegador",
  emailSender: "envio pelo Gmail",
  event: "evento",
  eventAgenda: "agenda de eventos",
  calendarFeed: "calendário",
  calendarSync: "agenda conectada",
  oauthApp: "aplicativo de login",
  mailbox: "caixa de e-mail",
  marketReport: "relatório de mercado",
  pushDevice: "aparelho",
  telegramLink: "Telegram",
};
