"use client";

import Link from "@/components/ui/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import type { CardView } from "@/modules/applications/card";
import { STAGE_LABELS, STAGE_TONES } from "@/modules/applications/stages";
import { Badge } from "@/components/ui/badge";
import { ActionMenu, MenuLink } from "@/components/ui/menu";
import { CardNoteLine } from "./card-note";
import { StageError, StageItems, useStageChange } from "./stage-change";

const COLUMNS = "lg:grid lg:grid-cols-[minmax(0,1fr)_168px_44px_minmax(0,200px)_130px_36px] lg:items-center lg:gap-4";

/** Todas as candidaturas em linhas, da mudança mais recente para a mais antiga. */
export function ApplicationsList({ cards, nowInput }: { cards: CardView[]; nowInput: string }) {
  const change = useStageChange({ nowInput });
  return (
    <div className="flex flex-col gap-3">
      <StageError>{change.error}</StageError>
      <div className="surface">
        <div className={`hidden border-b border-line px-5 py-2.5 text-xs text-fg-subtle ${COLUMNS}`} aria-hidden>
          <span>Vaga</span>
          <span>Etapa</span>
          <span className="text-right">Nota</span>
          <span>Situação</span>
          <span>Enviada</span>
          <span />
        </div>
        <ul className="divide-y divide-line">
          {cards.map((c) => (
            <li key={c.id} className={`relative flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-white/[0.02] sm:px-5 ${COLUMNS}`}>
              <div className="min-w-0 pr-10 lg:pr-0">
                <Link href={`/candidaturas/${c.id}`} className="block break-words text-sm font-medium leading-snug text-fg after:absolute after:inset-0 hover:text-accent lg:truncate">
                  {c.title}
                </Link>
                <p className="mt-0.5 truncate text-[13px] text-fg-subtle">
                  {c.company ?? "Empresa não informada"} · {c.source}
                  {c.via !== c.source && c.via !== "Site da vaga" ? ` · ${c.via}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Badge tone={STAGE_TONES[c.stage]}>{STAGE_LABELS[c.stage]}</Badge>
                {c.automatic ? (
                  <Badge>
                    <Sparkles className="size-3" aria-hidden />
                    <span className="sr-only">Modo automático</span>
                  </Badge>
                ) : null}
                {c.score !== null ? (
                  <Badge className="lg:hidden">
                    <span className="num">{c.score}%</span>
                  </Badge>
                ) : null}
              </div>
              <p className="num text-right text-[13px] text-fg-muted max-lg:hidden">{c.score === null ? "—" : `${c.score}%`}</p>
              <div className="min-w-0">{c.note ? <CardNoteLine note={c.note} /> : null}</div>
              <p className="num text-xs text-fg-subtle max-lg:hidden">{c.sentAt ?? "—"}</p>
              <ActionMenu label={`Opções de ${c.title}`} title={c.title} className="absolute right-2 top-2.5 z-10 lg:relative lg:right-auto lg:top-auto">
                <MenuLink icon={<ArrowUpRight aria-hidden />} href={`/candidaturas/${c.id}`}>
                  Abrir candidatura
                </MenuLink>
                <StageItems current={c.stage} onPick={(s) => change.request(c, s)} />
              </ActionMenu>
            </li>
          ))}
        </ul>
      </div>
      {change.dialog}
    </div>
  );
}
