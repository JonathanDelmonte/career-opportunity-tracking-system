"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Bookmark, BookmarkCheck, CalendarCheck2, Check, ExternalLink, Eye, EyeOff, Heart, Loader2, Trash2, UserCheck, type LucideIcon } from "lucide-react";
import { dismissEventAction, setEventStatusAction } from "@/modules/events/actions";
import { cn } from "@/lib/utils";
import type { SavedEventStatus } from "@/generated/prisma/enums";
import { buttonClass } from "@/components/ui/button";
import { ActionMenu, MenuItem, MenuLink, useCloseMenu } from "@/components/ui/menu";
import { useEventList } from "./event-list";

/** Situações que a pessoa marca num evento, com o texto do botão e o de depois de marcado. */
const STATUS: { value: SavedEventStatus; action: string; done: string; icon: LucideIcon }[] = [
  { value: "SAVED", action: "Salvar", done: "Salvo", icon: Bookmark },
  { value: "INTERESTED", action: "Confirmar interesse", done: "Tenho interesse", icon: Heart },
  { value: "REGISTERED", action: "Marcar como inscrito", done: "Inscrição feita", icon: CalendarCheck2 },
  { value: "ATTENDED", action: "Registrar presença", done: "Participei", icon: UserCheck },
];
const doneLabel = (status: SavedEventStatus) => STATUS.find((s) => s.value === status)!.done;

interface EventRef {
  profileId: string;
  eventId: string;
  title: string;
  status: SavedEventStatus | null;
  /** Já começou: dá para registrar presença. */
  begun: boolean;
}

function Hidden({ profileId, eventId }: Pick<EventRef, "profileId" | "eventId">) {
  return (
    <>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_eventId" value={eventId} />
    </>
  );
}

function SaveToggle({ status }: { status: SavedEventStatus | null }) {
  const { pending } = useFormStatus();
  const Icon = status ? BookmarkCheck : Bookmark;
  const label = status ? doneLabel(status) : "Salvar";
  return (
    <button
      type="submit"
      name="status"
      value={status ? "REMOVE" : "SAVED"}
      disabled={pending}
      aria-pressed={status !== null}
      aria-label={status ? `${label}. Remover dos salvos` : "Salvar no calendário"}
      className={buttonClass("ghost", "sm", cn("max-sm:size-10 max-sm:px-0", status && "text-accent hover:text-accent"))}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Icon aria-hidden />}
      <span className="max-sm:hidden">{label}</span>
    </button>
  );
}

function MenuOptions({ profileId, eventId, title, status, begun, url, action }: EventRef & { url: string | null; action: (fd: FormData) => void }) {
  const close = useCloseMenu();
  const list = useEventList();
  return (
    <>
      {STATUS.filter((s) => s.value !== "SAVED" && s.value !== status && (s.value !== "ATTENDED" || begun)).map((s) => (
        <form key={s.value} action={action} onSubmit={() => setTimeout(close)}>
          <Hidden profileId={profileId} eventId={eventId} />
          <input type="hidden" name="status" value={s.value} />
          <MenuItem type="submit" icon={<s.icon aria-hidden />}>
            {s.action}
          </MenuItem>
        </form>
      ))}
      {url ? (
        <MenuLink href={url} target="_blank" rel="noopener noreferrer nofollow" icon={<ExternalLink aria-hidden />}>
          Abrir a página do evento
        </MenuLink>
      ) : null}
      {status ? (
        <form action={action} onSubmit={() => setTimeout(close)}>
          <Hidden profileId={profileId} eventId={eventId} />
          <input type="hidden" name="status" value="REMOVE" />
          <MenuItem type="submit" icon={<Trash2 aria-hidden />}>
            Tirar dos salvos
          </MenuItem>
        </form>
      ) : list ? (
        <MenuItem
          icon={<EyeOff aria-hidden />}
          onClick={() => {
            close();
            list.dismiss(eventId, title);
          }}
        >
          Não tenho interesse
        </MenuItem>
      ) : null}
    </>
  );
}

/** Salvar e "⋯" de uma linha da lista. */
export function EventRowActions({ url, ...event }: EventRef & { url: string | null }) {
  const [state, action] = useActionState(setEventStatusAction, undefined);
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="-mr-1.5 flex items-center">
        <form action={action}>
          <Hidden {...event} />
          <SaveToggle status={event.status} />
        </form>
        <ActionMenu label={`Mais opções: ${event.title}`} title={event.title}>
          <MenuOptions {...event} url={url} action={action} />
        </ActionMenu>
      </div>
      {state && !state.ok ? (
        <span role="alert" className="max-w-52 text-right text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </div>
  );
}

function StatusButton({ value, selected, label, icon: Icon }: { value: string; selected: boolean; label: string; icon: LucideIcon }) {
  const { pending, data } = useFormStatus();
  const busy = pending && data?.get("status") === value;
  return (
    <button
      type="submit"
      name="status"
      value={value}
      disabled={pending || selected}
      aria-pressed={selected}
      className={cn(
        "inline-flex min-h-10 items-center gap-2 rounded-[10px] border px-3.5 py-1.5 text-sm transition-colors [&_svg]:size-4 [&_svg]:shrink-0",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        selected ? "border-accent/60 bg-accent/[0.12] font-medium text-fg [&_svg]:text-accent" : "border-line-strong bg-ink-850 text-fg-muted hover:border-white/25 hover:text-fg disabled:opacity-60",
      )}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : selected ? <Check aria-hidden /> : <Icon aria-hidden />}
      {label}
    </button>
  );
}

/** Situação do evento na página dele: salvo, interesse, inscrição e presença. */
export function EventStatusButtons({ profileId, eventId, status, begun }: Omit<EventRef, "title">) {
  const [state, action] = useActionState(setEventStatusAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden profileId={profileId} eventId={eventId} />
      <div className="flex flex-wrap items-center gap-2">
        {STATUS.filter((s) => s.value !== "ATTENDED" || begun || status === "ATTENDED").map((s) => {
          // Com interesse ou inscrição marcados, voltar atrás é "só salvar": o evento já está salvo.
          const label = status === s.value ? s.done : s.value === "SAVED" && status ? "Só salvar" : s.action;
          return <StatusButton key={s.value} value={s.value} selected={status === s.value} label={label} icon={s.icon} />;
        })}
        {status ? <StatusButton value="REMOVE" selected={false} label="Tirar dos salvos" icon={Trash2} /> : null}
      </div>
      {state?.message ? (
        <p role="status" className={cn("text-[13px]", state.ok ? "text-success" : "text-danger")}>
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

/** "Não tenho interesse" e o caminho de volta, na página do evento. */
export function DismissButton({ profileId, eventId, dismissed }: { profileId: string; eventId: string; dismissed: boolean }) {
  const [state, action, pending] = useActionState(dismissEventAction, undefined);
  return (
    <form action={action} className="inline-flex flex-wrap items-center gap-2">
      <Hidden profileId={profileId} eventId={eventId} />
      <input type="hidden" name="_refresh" value="1" />
      {dismissed ? <input type="hidden" name="undo" value="1" /> : null}
      <button type="submit" disabled={pending} className={buttonClass("ghost", "md", "min-h-10")}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : dismissed ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
        {dismissed ? "Mostrar de novo" : "Não tenho interesse"}
      </button>
      {state && !state.ok ? (
        <span role="alert" className="text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
