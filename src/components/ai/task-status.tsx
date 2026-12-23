import { Clock, Loader2, TriangleAlert } from "lucide-react";
import { TASK_LABELS, type TaskView } from "@/modules/ai/queue";
import { TaskControls } from "./request-forms";

const time = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const day = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
/** "às 14:30" ou, em outro dia, "em 24/12, às 21:00" (uma cota diária pode levar até o dia seguinte). */
const whenNext = (d: Date, now: Date) => `${day(d) === day(now) ? "" : `em ${day(d)}, `}às ${time(d)}`;

export const isActive = (t: TaskView | null | undefined) => t?.status === "QUEUED" || t?.status === "RUNNING";

/** A tarefa só interessa se for mais nova que o resultado já exibido (ou se ainda estiver rodando). */
export function pendingTask(task: TaskView | undefined, resultAt: Date | null): TaskView | null {
  if (!task || task.status === "DONE") return null;
  if (isActive(task)) return task;
  return !resultAt || task.createdAt > resultAt ? task : null;
}

/** Situação de uma tarefa de IA (na fila, rodando, falhou), com cancelar e tentar de novo. */
export function TaskStatusLine({ task, path, now = new Date() }: { task: TaskView; path: string; now?: Date }) {
  const label = TASK_LABELS[task.type];
  if (task.status === "RUNNING") {
    return (
      <p className="flex items-center gap-2 text-[13px] text-fg-muted" role="status">
        <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> {label}: gerando agora
        {task.attempts > 1 ? ` (tentativa ${task.attempts})` : ""}…
      </p>
    );
  }
  if (task.status === "QUEUED") {
    const waiting = task.nextAttemptAt.getTime() - now.getTime() > 5_000;
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3" role="status">
        <p className="flex items-start gap-2 text-[13px] text-fg-muted">
          {waiting ? <Clock className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /> : <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-accent" aria-hidden />}
          <span>
            {label}: {waiting ? `na fila, nova tentativa ${whenNext(task.nextAttemptAt, now)}.` : "na fila, começa em instantes."}
            {task.error ? <span className="block text-xs text-fg-subtle">{task.error}</span> : null}
          </span>
        </p>
        <TaskControls taskId={task.id} status={task.status} path={path} />
      </div>
    );
  }
  if (task.status === "FAILED") {
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-danger/25 bg-danger/[0.04] px-4 py-3" role="status">
        <p className="flex items-start gap-2 text-[13px] text-fg-muted">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
          <span>
            {label}: não foi possível concluir. {task.error ?? ""}
          </span>
        </p>
        <TaskControls taskId={task.id} status={task.status} path={path} />
      </div>
    );
  }
  if (task.status === "CANCELED") {
    return (
      <p className="text-xs text-fg-subtle">
        {label}: cancelada{task.error ? ` (${task.error.replace(/\.$/, "")})` : ""}.
      </p>
    );
  }
  return null;
}
