"use client";

import { useActionState, useOptimistic, useTransition } from "react";
import { KeyRound, Pause, Play, Plus, Server, SlidersHorizontal } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { deleteAiCredentialAction, pauseAiProviderAction, saveAiCredentialAction, saveProviderOrderAction, testAiCredentialAction } from "@/modules/ai/provider-actions";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Disclosure } from "@/components/ui/disclosure";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Panel } from "@/components/ui/layout";
import { SortableList } from "@/components/ui/sortable";
import { ProviderFacts, ProviderForm, type AiProviderView } from "./provider-form";
import { QuotaUse } from "./quota-use";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: "Conectado", tone: "success" },
  invalid_key: { label: "Chave recusada", tone: "danger" },
  no_credit: { label: "Sem créditos", tone: "warning" },
  rate_limited: { label: "Limite do provedor", tone: "warning" },
  error: { label: "Com erro", tone: "danger" },
};

const ACTIONS = { save: saveAiCredentialAction, test: testAiCredentialAction, pause: pauseAiProviderAction, remove: deleteAiCredentialAction };

/** O último resultado, com o provedor a que ele se refere: depois de salvo, o cartão muda de lista e a mensagem vai junto. */
interface Outcome {
  provider: string;
  result: FormState;
}

function ProviderRow({ view, position, handle, state, action }: { view: AiProviderView; position: number | null; handle: React.ReactNode; state: FormState; action: (fd: FormData) => void }) {
  const s = view.status!;
  const own = view.provider === "compatible";
  const badge = s.paused
    ? { label: "Pausado", tone: "neutral" as const }
    : s.quotaBack
      ? { label: "Cota esgotada", tone: "warning" as const }
      : (STATUS[s.lastStatus ?? ""] ?? { label: "Não testado", tone: "warning" as const });
  const facts = [s.modelLabel, view.plans ? view.plans[s.plan] : s.free ? "Gratuito" : "Pago por uso", own ? s.baseUrl : null, s.hint ? `chave ${s.hint}` : null].filter(Boolean);
  const titleId = `ai-${view.provider}-title`;

  return (
    <section aria-labelledby={titleId} className={cn("rounded-xl border border-line-strong bg-ink-850", s.paused && "border-dashed")}>
      <div className="flex items-start gap-1 py-3 pl-1 pr-4">
        {handle}
        <div className="flex min-w-0 flex-1 flex-col gap-3 pt-1.5">
          <div>
            <h3 id={titleId} className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
              {position ? <span className="num text-fg-subtle">{position}.</span> : null}
              {view.label}
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </h3>
            <p className="mt-0.5 break-words text-[13px] leading-relaxed text-fg-muted">{facts.join(" · ")}</p>
          </div>
          {s.lastError && !s.paused ? <p className="text-[13px] text-danger">{s.lastError}</p> : null}
          <QuotaUse view={view} />
          <div className="flex flex-wrap items-center gap-2">
            <form action={action}>
              <input type="hidden" name="provider" value={view.provider} />
              <input type="hidden" name="intent" value="pause" />
              <input type="hidden" name="pause" value={s.paused ? "0" : "1"} />
              <SubmitButton size="sm" variant={s.paused ? "accent" : "secondary"} pendingLabel="Salvando…">
                {s.paused ? <Play aria-hidden /> : <Pause aria-hidden />} {s.paused ? "Voltar a usar" : "Pausar"}
              </SubmitButton>
            </form>
            <form action={action}>
              <input type="hidden" name="provider" value={view.provider} />
              <input type="hidden" name="intent" value="test" />
              <SubmitButton size="sm" variant="ghost" pendingLabel={own ? "Testando…" : "Conferindo…"}>
                {own ? "Testar de novo" : "Conferir a chave"}
              </SubmitButton>
            </form>
            <form action={action} className="ml-auto">
              <input type="hidden" name="provider" value={view.provider} />
              <input type="hidden" name="intent" value="remove" />
              <ConfirmSubmit confirmLabel={own ? "Remover o servidor" : "Remover a chave"}>Remover</ConfirmSubmit>
            </form>
          </div>
          <FormMessage state={state} />
          <Disclosure icon={<SlidersHorizontal />} title="Ajustar" summary={own ? "Endereço, modelo e contexto" : "Chave, plano e modelo"}>
            <div className="flex flex-col gap-5">
              <ProviderForm view={view} state={state} action={action} />
              <ProviderFacts view={view} />
            </div>
          </Disclosure>
        </div>
      </div>
    </section>
  );
}

export function AiProviders({ configured, available }: { configured: AiProviderView[]; available: AiProviderView[] }) {
  const [last, run] = useActionState(async (_prev: Outcome | undefined, fd: FormData): Promise<Outcome> => {
    const action = ACTIONS[fd.get("intent") as keyof typeof ACTIONS];
    return { provider: String(fd.get("provider")), result: await action(undefined, fd) };
  }, undefined);
  const [order, setOrder] = useOptimistic(configured);
  const [, start] = useTransition();
  const stateOf = (view: AiProviderView) => (last?.provider === view.provider ? last.result : undefined);
  const inUse = order.filter((v) => !v.status!.paused);
  const removed = available.find((v) => stateOf(v)?.ok);

  return (
    <>
      {configured.length ? (
        <Panel
          title="Seus provedores"
          description={
            configured.length > 1
              ? "Nas tarefas sem escolha própria, o Farol tenta de cima para baixo: se um falhar ou ficar sem cota, passa para o seguinte. Arraste para mudar a ordem."
              : "Some outro provedor abaixo para o Farol ter para onde ir quando este falhar ou ficar sem cota."
          }
        >
          <SortableList
            items={order}
            itemKey={(v) => v.provider}
            itemLabel={(v) => v.label}
            onReorder={(next) =>
              start(async () => {
                setOrder(next);
                await saveProviderOrderAction(next.map((v) => v.provider));
              })
            }
            className="-mx-2 flex flex-col gap-3"
          >
            {(view, handle) => (
              <ProviderRow
                view={view}
                position={configured.length > 1 && !view.status!.paused ? inUse.indexOf(view) + 1 : null}
                handle={configured.length > 1 ? handle : <span className="w-3 shrink-0" />}
                state={stateOf(view)}
                action={run}
              />
            )}
          </SortableList>
        </Panel>
      ) : null}

      {available.length ? (
        <Panel title={configured.length ? "Adicionar outro provedor" : "Escolha um provedor"} description="A chave é conferida com o provedor, fica criptografada e nunca volta a ser exibida.">
          <div className="flex flex-col gap-3">
            {removed ? <FormMessage state={stateOf(removed)} /> : null}
            {available.map((view, i) => {
              const state = stateOf(view);
              return (
                <Disclosure
                  key={view.provider}
                  icon={view.provider === "compatible" ? <Server /> : configured.length ? <Plus /> : <KeyRound />}
                  title={view.label}
                  summary={view.highlight}
                  open={!configured.length && i === 0}
                >
                  <div className="flex flex-col gap-5">
                    <ProviderFacts view={view} />
                    <ProviderForm view={view} state={state} action={run} />
                    {state && !state.ok ? <FormMessage state={state} /> : null}
                  </div>
                </Disclosure>
              );
            })}
          </div>
        </Panel>
      ) : null}
    </>
  );
}
