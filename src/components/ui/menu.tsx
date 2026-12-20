"use client";

import { createContext, use, useEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonClass } from "./button";
import { PickerPanel } from "./picker-panel";

const item =
  "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors hover:bg-white/[0.07] sm:min-h-10 " +
  "focus-visible:bg-white/[0.07] focus-visible:outline-none disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0";
const tones = { normal: "text-fg [&_svg]:text-fg-subtle", danger: "text-danger" };

const CloseMenu = createContext<() => void>(() => {});
/** Fecha o menu em volta e devolve o foco ao botão que o abriu. */
export const useCloseMenu = () => use(CloseMenu);

interface ItemProps {
  icon: ReactNode;
  tone?: keyof typeof tones;
}

/** Linha do menu. Dentro de um formulário, mostra que está enviando. */
export function MenuItem({ icon, tone = "normal", children, ...props }: ItemProps & ComponentProps<"button">) {
  const { pending } = useFormStatus();
  return (
    <button type="button" data-menu-item disabled={pending} className={cn(item, tones[tone])} {...props}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export function MenuLink({ icon, children, ...props }: ItemProps & ComponentProps<"a">) {
  return (
    <a data-menu-item className={cn(item, tones.normal)} {...props}>
      {icon}
      {children}
    </a>
  );
}

function ConfirmButton({ label, tone }: { label: string; tone: "danger" | "accent" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(tone, "md", "flex-1")}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {label}
    </button>
  );
}

/** Pergunta que toma o lugar das opções antes de algo que apaga ou substitui. */
export function MenuConfirm({
  title,
  detail,
  confirmLabel = "Excluir",
  tone = "danger",
  error,
  onCancel,
  children,
  ...form
}: {
  title: string;
  detail?: string;
  confirmLabel?: string;
  tone?: "danger" | "accent";
  error?: string;
  onCancel: () => void;
} & ComponentProps<"form">) {
  return (
    <form role="alertdialog" aria-label={title} className="p-3" {...form}>
      {children}
      <p className="break-words text-sm font-medium leading-snug text-fg">{title}</p>
      {detail ? <p className="mt-1 text-[13px] leading-snug text-fg-subtle">{detail}</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex gap-2">
        <Button autoFocus onClick={onCancel} className="flex-1">
          Cancelar
        </Button>
        <ConfirmButton label={confirmLabel} tone={tone} />
      </div>
    </form>
  );
}

/** Botão "⋯" com as ações de um item. No celular, abre como gaveta com o nome dele. */
export function ActionMenu({
  label,
  title,
  className,
  children,
}: {
  label: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus({ preventScroll: true });
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const items = [...(panelRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? [])];
    if (items.length) items[(items.indexOf(document.activeElement as HTMLElement) + by + items.length) % items.length]!.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-white/[0.07] hover:text-fg sm:size-9",
          open && "bg-white/[0.07] text-fg",
          className,
        )}
      >
        <MoreHorizontal className="size-5" aria-hidden />
      </button>
      {open ? (
        <PickerPanel anchor={triggerRef} panelRef={panelRef} onClose={() => setOpen(false)} title={title} align="end" minWidth={252}>
          <div onKeyDown={onKeyDown} className="scrollbar-thin flex flex-col overflow-y-auto p-1.5">
            <CloseMenu value={close}>{children}</CloseMenu>
          </div>
        </PickerPanel>
      ) : null}
    </>
  );
}
