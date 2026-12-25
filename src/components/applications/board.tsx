"use client";

import { useOptimistic, useRef, useState, type DragEvent } from "react";
import Link from "@/components/ui/link";
import { ArrowUpRight, CheckCheck, Sparkles } from "lucide-react";
import type { CardView } from "@/modules/applications/card";
import { BOARD_COLUMNS, columnOf, STAGE_LABELS, STAGE_TONES, type BoardColumn, type Stage } from "@/modules/applications/stages";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { ActionMenu, MenuLink } from "@/components/ui/menu";
import { ApproveList } from "./approve-list";
import { CardNoteLine } from "./card-note";
import { StageError, StageItems, useStageChange } from "./stage-change";

/** Cartões por coluna; o resto fica na lista, que tem todos. */
const COLUMN_MAX = 40;

type Card = CardView & { moving?: boolean };

const EMPTY: Record<BoardColumn["key"], string> = {
  prepare: "Use “Candidatar-se” numa vaga para começar.",
  approve: "O que estiver pronto para sair fica aqui.",
  sent: "Nenhum envio ainda.",
  interview: "Nenhuma entrevista.",
  result: "Nada encerrado.",
};

function BoardCard({ card, dragging, onDrag, onStage }: { card: Card; dragging: boolean; onDrag: (card: Card | null) => void; onStage: (card: Card, stage: Stage) => void }) {
  // A etapa só aparece quando a coluna junta mais de uma.
  const showStage = columnOf(card.stage).stages.length > 1 && card.stage !== "SELECTED" && card.stage !== "SENT";
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", card.id);
        e.dataTransfer.effectAllowed = "move";
        onDrag(card);
      }}
      onDragEnd={() => onDrag(null)}
      className={cn(
        "group relative flex flex-col gap-2 rounded-xl border border-line bg-ink-800 p-3 transition-colors hover:border-line-strong hover:bg-ink-750 xl:cursor-grab",
        dragging && "opacity-40",
        card.moving && "opacity-60",
      )}
    >
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <Link
            href={`/candidaturas/${card.id}`}
            draggable={false}
            className="line-clamp-2 break-words text-[13px] font-medium leading-snug text-fg after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent"
          >
            {card.title}
          </Link>
          <p className="mt-0.5 truncate text-xs text-fg-subtle">{card.company ?? "Empresa não informada"}</p>
        </div>
        <ActionMenu label={`Opções de ${card.title}`} title={card.title} className="relative z-10 -mr-1.5 -mt-1.5 size-9 sm:size-8">
          <MenuLink icon={<ArrowUpRight aria-hidden />} href={`/candidaturas/${card.id}`}>
            Abrir candidatura
          </MenuLink>
          <StageItems current={card.stage} onPick={(s) => onStage(card, s)} />
        </ActionMenu>
      </div>
      {showStage || card.score !== null || card.automatic ? (
        <div className="flex flex-wrap items-center gap-1">
          {showStage ? <Badge tone={STAGE_TONES[card.stage]}>{STAGE_LABELS[card.stage]}</Badge> : null}
          {card.score !== null ? (
            <Badge>
              <span className="num">{card.score}%</span>
            </Badge>
          ) : null}
          {card.automatic ? (
            <Badge>
              <Sparkles className="size-3" aria-hidden /> Automática
            </Badge>
          ) : null}
        </div>
      ) : null}
      {card.note && !card.moving ? <CardNoteLine note={card.note} /> : null}
    </li>
  );
}

/** Quadro das candidaturas: cinco colunas, com arrastar no computador e menu de etapas em qualquer tela. */
export function Board({ profileId, cards, nowInput, autoSubmit, listHref }: { profileId: string; cards: CardView[]; nowInput: string; autoSubmit: boolean; listHref: string }) {
  const [items, move] = useOptimistic<Card[], { id: string; stage: Stage }>(cards, (list, m) => list.map((c) => (c.id === m.id ? { ...c, stage: m.stage, moving: true } : c)));
  const [drag, setDrag] = useState<Card | null>(null);
  const [over, setOver] = useState<BoardColumn["key"] | null>(null);
  const [approving, setApproving] = useState(false);
  const change = useStageChange({ nowInput, onMove: (id, stage) => move({ id, stage }) });
  const strip = useRef<HTMLDivElement>(null);

  const drop = (e: DragEvent, column: BoardColumn) => {
    e.preventDefault();
    setOver(null);
    const card = items.find((c) => c.id === e.dataTransfer.getData("text/plain"));
    setDrag(null);
    if (!card || columnOf(card.stage).key === column.key) return;
    if (column.drop === null) change.askResult(card);
    else change.request(card, column.key === "prepare" && card.hasResume ? "RESUME_READY" : column.drop);
  };

  const inColumn = (key: BoardColumn["key"]) => items.filter((c) => columnOf(c.stage).key === key && !c.inFlight);
  const toApprove = inColumn("approve");
  const readyElsewhere = inColumn("prepare").filter((c) => !c.problem);
  const waiting = toApprove.filter((c) => !c.problem).length;

  return (
    <div className="flex flex-col gap-3">
      <StageError>{change.error}</StageError>
      {/* No celular, uma coluna por vez: os botões levam até ela. */}
      <nav aria-label="Colunas" className="scrollbar-thin -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:-mx-6 sm:px-6 xl:hidden">
        {BOARD_COLUMNS.map((column) => (
          <button
            key={column.key}
            type="button"
            onClick={() => strip.current?.querySelector(`[data-column="${column.key}"]`)?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" })}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-white/[0.04] px-3 text-[13px] text-fg-muted hover:text-fg"
          >
            {column.label}
            <span className="num text-xs text-fg-subtle">{items.filter((c) => column.stages.includes(c.stage)).length}</span>
          </button>
        ))}
      </nav>
      <div
        ref={strip}
        className="scrollbar-thin -mx-4 flex snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:scroll-px-6 sm:px-6 xl:mx-0 xl:grid xl:snap-none xl:grid-cols-5 xl:overflow-visible xl:px-0"
      >
        {BOARD_COLUMNS.map((column) => {
          const list = items.filter((c) => column.stages.includes(c.stage));
          return (
            <section
              key={column.key}
              data-column={column.key}
              aria-label={`${column.label}: ${list.length}`}
              onDragOver={(e) => {
                if (!drag) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over !== column.key) setOver(column.key);
              }}
              onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
              onDrop={(e) => drop(e, column)}
              className={cn(
                "flex min-h-56 w-[84vw] max-w-[340px] shrink-0 snap-start flex-col rounded-2xl border bg-ink-900 transition-colors xl:w-auto xl:max-w-none",
                over === column.key ? "border-accent/50 bg-accent/[0.04]" : "border-line",
              )}
            >
              <header className="flex min-h-12 items-center gap-2 px-3 py-2">
                <h2 className="text-[13px] font-semibold text-fg">{column.label}</h2>
                <span className="num text-xs text-fg-subtle">{list.length}</span>
                {column.key === "approve" && (waiting || readyElsewhere.length) ? (
                  <Button variant={waiting ? "accent" : "ghost"} size="sm" className="ml-auto" onClick={() => setApproving(true)}>
                    <CheckCheck aria-hidden /> Aprovar {waiting || null}
                  </Button>
                ) : null}
              </header>
              {list.length ? (
                <ul className="scrollbar-thin flex flex-col gap-2 px-2 pb-2 xl:max-h-[68vh] xl:overflow-y-auto">
                  {list.slice(0, COLUMN_MAX).map((c) => (
                    <BoardCard key={c.id} card={c} dragging={drag?.id === c.id} onDrag={setDrag} onStage={change.request} />
                  ))}
                  {list.length > COLUMN_MAX ? (
                    <li>
                      <Link href={listHref} className={buttonClass("ghost", "sm", "w-full")}>
                        Ver mais {list.length - COLUMN_MAX} na lista
                      </Link>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="px-3 pb-4 text-xs leading-relaxed text-fg-subtle">{EMPTY[column.key]}</p>
              )}
            </section>
          );
        })}
      </div>
      {change.dialog}
      {approving ? <ApproveList profileId={profileId} cards={toApprove} others={readyElsewhere} autoSubmit={autoSubmit} onClose={() => setApproving(false)} /> : null}
    </div>
  );
}
