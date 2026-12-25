"use client";

import { useActionState, useState } from "react";
import Link from "@/components/ui/link";
import { CheckCheck, FileText, Mail, MessageSquareText, Send } from "lucide-react";
import { approveApplicationsAction } from "@/modules/applications/actions";
import type { CardView } from "@/modules/applications/card";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState, Notice } from "@/components/ui/layout";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

function Row({ card, checked, refused, onToggle }: { card: CardView; checked: boolean; refused?: string; onToggle: () => void }) {
  const blocked = refused ?? card.problem;
  return (
    <li className="flex items-start gap-3 py-4 first:pt-0">
      <input
        type="checkbox"
        name="id"
        value={card.id}
        checked={checked && !card.problem}
        disabled={Boolean(card.problem)}
        onChange={onToggle}
        aria-label={`Aprovar ${card.title}`}
        className="checkbox-tick mt-0.5 size-[18px] shrink-0 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 transition-colors checked:border-accent checked:bg-accent hover:border-white/25 disabled:cursor-not-allowed disabled:opacity-40"
      />
      <div className="min-w-0 flex-1">
        <p className={cn("break-words text-sm font-medium leading-snug", card.problem ? "text-fg-muted" : "text-fg")}>{card.title}</p>
        <p className="mt-0.5 text-[13px] text-fg-subtle">
          {card.company ?? "Empresa não informada"} · {card.via}
        </p>
        <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <FileText className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
            <span className="truncate">{card.resumeTitle ?? "Sem currículo"}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Mail className="size-3.5 text-fg-subtle" aria-hidden /> {card.hasLetter ? "Com carta" : "Sem carta"}
          </span>
          {card.toReview ? (
            <span className="inline-flex items-center gap-1.5 text-warning">
              <MessageSquareText className="size-3.5" aria-hidden /> {card.toReview} {card.toReview === 1 ? "resposta para conferir" : "respostas para conferir"}
            </span>
          ) : null}
        </p>
        {blocked ? <p className={cn("mt-1.5 text-[13px]", refused ? "text-danger" : "text-warning")}>{blocked}</p> : null}
      </div>
      <Link href={`/candidaturas/${card.id}`} className="shrink-0 rounded-md px-2 py-1 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg">
        Revisar
      </Link>
    </li>
  );
}

/**
 * A pessoa aprova a lista de uma vez. Os e-mails saem pelo Gmail dela e os formulários vão para a fila da
 * extensão, sempre dentro dos limites. O que não puder ir fica de fora, com o motivo.
 */
export function ApproveList({ profileId, cards, others, autoSubmit, onClose }: { profileId: string; cards: CardView[]; others: CardView[]; autoSubmit: boolean; onClose: () => void }) {
  const [state, action] = useActionState(approveApplicationsAction, undefined);
  // As que esperam aprovação já vêm marcadas; as que ainda estão em preparação, só se a pessoa marcar.
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const refused = new Map(state?.data?.refused.map((r) => [r.id, r.reason]));
  const waiting = new Set(cards.map((c) => c.id));
  const isOn = (c: CardView) => waiting.has(c.id) !== changed.has(c.id);
  const all = [...cards, ...others];
  const ready = all.filter((c) => !c.problem);
  const selected = ready.filter(isOn);
  const review = selected.reduce((n, c) => n + c.toReview, 0);
  const toggle = (id: string) => setChanged((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]));
  const rows = (list: CardView[]) => (
    <ul className="divide-y divide-line">
      {list.map((c) => (
        <Row key={c.id} card={c} checked={isOn(c)} refused={refused.get(c.id)} onToggle={() => toggle(c.id)} />
      ))}
    </ul>
  );

  return (
    <Drawer title="Aprovar candidaturas" description="Confira a lista: só sai o que você marcar aqui." icon={<CheckCheck />} guard={false} onClose={onClose}>
      <form action={action} className="flex min-h-0 flex-1 flex-col">
        <input type="hidden" name="_profileId" value={profileId} />
        <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <FormMessage state={state} className="mb-5" />
          {cards.length ? rows(cards) : null}
          {others.length ? (
            <section aria-labelledby="tambem-prontas" className={cn(cards.length > 0 && "mt-2 border-t border-line pt-5")}>
              <h3 id="tambem-prontas" className="mb-4 text-[13px] font-medium text-fg-muted">
                Em preparação, sem nada faltando
              </h3>
              {rows(others)}
            </section>
          ) : null}
          {all.length || state?.ok ? null : <EmptyState icon={<Send />} title="Nada para aprovar" description="As candidaturas prontas aparecem aqui." />}
          {ready.length ? (
            <Notice tone="neutral" className="mt-5">
              <ul className="flex list-disc flex-col gap-1 pl-4">
                <li>Vagas por e-mail saem pelo seu Gmail, com o currículo em anexo.</li>
                <li>
                  Formulários entram na fila da extensão, que abre e preenche um por vez.{" "}
                  {autoSubmit ? "Ela só clica em Enviar onde não há login, teste, CAPTCHA nem aceite; nos outros, o clique é seu." : "O clique em Enviar é seu."}
                </li>
                <li>Tudo respeita os seus limites de dia, horário e quantidade.</li>
              </ul>
            </Notice>
          ) : null}
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">
          {review ? <p className="mr-auto text-[13px] text-fg-subtle">Aprovar também confirma {review === 1 ? "a resposta marcada" : `as ${review} respostas marcadas`} para conferir.</p> : null}
          <Button variant={ready.length ? "ghost" : "secondary"} onClick={onClose}>
            {ready.length ? "Cancelar" : "Fechar"}
          </Button>
          {ready.length ? (
            <SubmitButton variant="accent" pendingLabel="Aprovando…" disabled={!selected.length}>
              Aprovar {selected.length === 1 ? "1 candidatura" : `${selected.length} candidaturas`}
            </SubmitButton>
          ) : null}
        </footer>
      </form>
    </Drawer>
  );
}
