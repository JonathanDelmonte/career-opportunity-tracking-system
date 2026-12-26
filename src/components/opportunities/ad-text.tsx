"use client";

import { createContext, use, useActionState, useState, type ReactNode } from "react";
import { ClipboardPaste, PencilLine } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { setAdTextAction } from "@/modules/opportunities/actions";
import { AD_TEXT_MAX } from "@/modules/opportunities/labels";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickValue, SubmitButton } from "@/components/ui/form-controls";
import { useToast } from "@/components/ui/toast";

interface AdText {
  profileId: string;
  matchId: string;
  /** O texto que a pessoa já colou. */
  text: string | null;
}

const Panel = createContext<{ open: () => void; text: string | null }>({ open: () => {}, text: null });

/** Em volta da página da vaga: o botão que abre o painel some quando o texto chega, e o aviso de que deu certo precisa ficar. */
export function AdTextPanel({ children, ...ad }: AdText & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <Panel value={{ open: () => setOpen(true), text: ad.text }}>
      {children}
      {open ? (
        <AdTextDrawer
          {...ad}
          onClose={() => setOpen(false)}
          onSaved={(message) => {
            setOpen(false);
            toast.show(message);
          }}
        />
      ) : null}
      {toast.view}
    </Panel>
  );
}

/** Abre o painel para colar ou corrigir o texto completo do anúncio. */
export function AdTextButton({ variant = "secondary" }: { variant?: "secondary" | "ghost" }) {
  const { open, text } = use(Panel);
  return (
    <Button size="sm" variant={variant} onClick={open}>
      {text ? <PencilLine aria-hidden /> : <ClipboardPaste aria-hidden />} {text ? "Corrigir o texto" : "Colar o texto da vaga"}
    </Button>
  );
}

function AdTextDrawer({ profileId, matchId, text, onClose, onSaved }: AdText & { onClose: () => void; onSaved: (message: string) => void }) {
  const [state, action] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await setAdTextAction(prev, fd);
    if (result?.ok) onSaved(result.message ?? "Texto guardado.");
    return result;
  }, undefined);
  const ids = (
    <>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_matchId" value={matchId} />
    </>
  );
  return (
    <Drawer title="Texto completo da vaga" description="A elegibilidade, a análise com IA, o currículo e a carta passam a usar este texto." icon={<ClipboardPaste />} onClose={onClose}>
      <form action={action} className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6" noValidate>
        {ids}
        <Field
          label="Texto da vaga"
          htmlFor="ad-text"
          required
          error={errorsFor(state, "text")}
          hint="Abra a vaga no site, copie só a descrição e cole aqui. O texto fica só neste perfil. Se o seu nome ou os seus contatos vierem junto, o Farol apaga."
        >
          <Textarea id="ad-text" name="text" rows={16} maxLength={AD_TEXT_MAX} defaultValue={pickValue(state, "text", text ?? "")} aria-describedby="ad-text-msg" />
        </Field>
        {/* O erro do texto já aparece embaixo do campo. */}
        <FormMessage state={errorsFor(state, "text") ? undefined : state} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <DrawerCancel />
          <SubmitButton variant="accent" pendingLabel="Guardando…">
            Guardar o texto
          </SubmitButton>
        </div>
      </form>
      {text ? (
        <form action={action} className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-5 py-4 text-[13px] text-fg-subtle sm:px-6">
          {ids}
          <input type="hidden" name="intent" value="remove" />
          <span className="min-w-0 flex-1">Prefere o que a fonte mandou?</span>
          <ConfirmSubmit confirmLabel="Apagar o texto">Voltar ao original</ConfirmSubmit>
        </form>
      ) : null}
    </Drawer>
  );
}
