import type { RequestMeta } from "@/modules/audit/audit";

/** Registro de auditoria das tarefas que rodam em segundo plano (sem requisição de navegador). */
export const TASK_META: RequestMeta = { ipAddress: null, userAgent: "Farol (tarefa de IA)" };
