"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { changeStageAction } from "@/modules/applications/actions";
import { isAfterSending, isPreparing, STAGE_HELP, STAGE_LABELS, STAGE_TONES, STAGES, type Stage } from "@/modules/applications/stages";
import { cn } from "@/lib/utils";
import type { BadgeTone } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { MenuItem, useCloseMenu } from "@/components/ui/menu";

export interface StageTarget {
  id: string;
  title: string;
  stage: Stage;
}

type Ask = { kind: "sent"; target: StageTarget; stage: Stage } | { kind: "result"; target: StageTarget };

const RESULTS: Stage[] = ["APPROVED", "REJECTED", "CLOSED", "EXPIRED"];

const DOTS: Record<BadgeTone, string> = { neutral: "bg-fg-subtle", accent: "bg-accent", blue: "bg-blue", success: "bg-success", warning: "bg-warning", danger: "bg-danger" };
export const StageDot = ({ stage, className }: { stage: Stage; className?: string }) => <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOTS[STAGE_TONES[stage]], className)} />;

function SentDialog({ stage, nowInput, onConfirm, onClose }: { stage: Stage; nowInput: string; onConfirm: (sentAt: string) => void; onClose: () => void }) {
  const [when, setWhen] = useState(nowInput);
  return (
    <Dialog
      title="Quando você se candidatou?"
      description="Esta candidatura ainda não tinha saído pelo Farol. O registro guarda a data e uma cópia do currículo, da carta e das respostas escolhidas."
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(when);
        }}
      >
        <Field label="Data e hora do envio" htmlFor="stage-sent-at">
          <Input id="stage-sent-at" type="datetime-local" value={when} max={nowInput} required onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent">
            {stage === "SENT" ? "Registrar envio" : `Registrar e mudar para ${STAGE_LABELS[stage]}`}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ResultDialog({ onConfirm, onClose }: { onConfirm: (stage: Stage) => void; onClose: () => void }) {
  const [stage, setStage] = useState("");
  return (
    <Dialog title="Como terminou?" onClose={onClose}>
      <ChoiceGroup
        label="Resultado"
        variant="cards"
        options={RESULTS.map((s) => ({ value: s, label: STAGE_LABELS[s], description: STAGE_HELP[s] }))}
        value={stage}
        onChange={setStage}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button variant="accent" disabled={!stage} onClick={() => onConfirm(stage as Stage)}>
          Salvar
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * Muda a etapa de uma candidatura, perguntando antes o que faltar: a data do envio, quando a mudança pula
 * direto para depois dele, e o resultado, quando a pessoa só disse que terminou.
 */
export function useStageChange({ nowInput, onMove }: { nowInput: string; onMove?: (id: string, stage: Stage) => void }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (target: StageTarget, stage: Stage, sentAt?: string) => {
    setAsk(null);
    setError(null);
    start(async () => {
      onMove?.(target.id, stage);
      const fd = new FormData();
      fd.set("_applicationId", target.id);
      fd.set("stage", stage);
      if (sentAt) fd.set("sentAt", sentAt);
      const result = await changeStageAction(undefined, fd);
      if (!result?.ok) setError(result?.message ?? "Não foi possível mudar a etapa.");
    });
  };
  const request = (target: StageTarget, stage: Stage) => {
    if (target.stage === stage) return;
    if (isPreparing(target.stage) && isAfterSending(stage)) setAsk({ kind: "sent", target, stage });
    else run(target, stage);
  };

  const dialog =
    ask?.kind === "sent" ? (
      <SentDialog stage={ask.stage} nowInput={nowInput} onConfirm={(when) => run(ask.target, ask.stage, when)} onClose={() => setAsk(null)} />
    ) : ask?.kind === "result" ? (
      <ResultDialog
        onConfirm={(stage) => {
          setAsk(null);
          request(ask.target, stage);
        }}
        onClose={() => setAsk(null)}
      />
    ) : null;
  return { request, askResult: (target: StageTarget) => setAsk({ kind: "result", target }), dialog, error, pending };
}

/** Itens de menu com as etapas para onde a candidatura pode ir. */
export function StageItems({ current, onPick }: { current: Stage; onPick: (stage: Stage) => void }) {
  const close = useCloseMenu();
  return (
    <>
      <p className="px-3 pb-1 pt-2 text-xs text-fg-subtle">Mudar a etapa para</p>
      {STAGES.filter((s) => s !== current).map((s) => (
        <MenuItem
          key={s}
          icon={
            <span className="flex size-4 items-center justify-center">
              <StageDot stage={s} />
            </span>
          }
          onClick={() => {
            close();
            onPick(s);
          }}
        >
          {STAGE_LABELS[s]}
        </MenuItem>
      ))}
    </>
  );
}

/** Etapa atual como botão que abre a lista (página da candidatura). */
export function StagePicker({ target, nowInput }: { target: StageTarget; nowInput: string }) {
  const { request, dialog, error, pending } = useStageChange({ nowInput });
  return (
    <div className="flex flex-col gap-2">
      <label className="relative block">
        <span className="sr-only">Etapa da candidatura</span>
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center">{pending ? <Loader2 className="size-4 animate-spin text-accent" aria-hidden /> : <StageDot stage={target.stage} />}</span>
        <select
          value={target.stage}
          disabled={pending}
          onChange={(e) => request(target, e.target.value as Stage)}
          className={buttonClass("secondary", "md", "w-full appearance-none justify-start pl-8 pr-9 text-left")}
        >
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABELS[s]}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
      </label>
      <p className="text-[13px] leading-snug text-fg-subtle">{STAGE_HELP[target.stage]}</p>
      <StageError>{error}</StageError>
      {dialog}
    </div>
  );
}

export function StageError({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-[13px] text-danger">
      {children}
    </p>
  ) : null;
}
