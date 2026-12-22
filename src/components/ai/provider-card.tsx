"use client";

import { useActionState, useMemo, useState, useTransition } from "react";
import { ExternalLink, KeyRound, RefreshCw } from "lucide-react";
import { deleteAiCredentialAction, loadOpenRouterModelsAction, saveAiCredentialAction, testAiCredentialAction, type OpenRouterOption } from "@/modules/ai/actions";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

export interface AiModelOption {
  id: string;
  label: string;
  input: number;
  output: number;
  note: string;
  preview?: boolean;
}

export interface AiProviderView {
  provider: "anthropic" | "openai" | "groq" | "openrouter";
  label: string;
  keysUrl: string;
  pricingUrl: string;
  dataPolicyUrl: string;
  dataPolicy: string;
  billing: string;
  keyPlaceholder: string;
  hasFreePlan: boolean;
  defaultModel: string;
  models: AiModelOption[];
  /** Destaque curto (ex.: "Para começar grátis"). */
  highlight?: string;
  /** Observação sobre o provedor (ex.: alternativa automática em recusas). */
  extra?: string;
  status: null | {
    hint: string;
    plan: "free" | "paid";
    model: string;
    price: { input: number; output: number } | null;
    lastStatus: string | null;
    lastError: string | null;
    checkedAt: string | null;
  };
}

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: "Conectado", tone: "success" },
  invalid_key: { label: "Chave recusada", tone: "danger" },
  no_credit: { label: "Sem créditos", tone: "warning" },
  rate_limited: { label: "Limite do provedor", tone: "warning" },
  error: { label: "Com erro", tone: "danger" },
};

const usd = (n: number) => `US$ ${n.toLocaleString("pt-BR", { maximumFractionDigits: n < 1 ? 3 : 2 })}`;

function priceLabel(input: number | null, output: number | null) {
  if (input === null || output === null) return "preço variável";
  if (input === 0 && output === 0) return "grátis";
  return `${usd(input)} / ${usd(output)} por milhão (entrada/saída)`;
}

/** Escolha do modelo no OpenRouter: lista ao vivo (só modelos com resposta estruturada) ou ID digitado. */
function OpenRouterModelField({ current, error }: { current: { model: string; price: { input: number; output: number } | null } | null; error?: string[] }) {
  const [models, setModels] = useState<OpenRouterOption[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [model, setModel] = useState(current?.model ?? "");
  const [onlyFree, setOnlyFree] = useState(true);
  const known = useMemo(() => models?.find((m) => m.id === model) ?? null, [models, model]);
  const price = known ? { input: known.input, output: known.output } : current && current.model === model ? current.price : null;
  const visible = (models ?? []).filter((m) => !onlyFree || m.free);

  return (
    <div className="flex flex-col gap-3 @md:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await loadOpenRouterModelsAction();
              if (res.ok) {
                setModels(res.models);
                setMessage(res.models.length ? null : "Nenhum modelo com resposta estruturada na lista agora.");
              } else setMessage(res.message);
            })
          }
        >
          <RefreshCw className={pending ? "animate-spin" : undefined} aria-hidden /> {models ? "Atualizar lista" : "Carregar modelos do OpenRouter"}
        </Button>
        {models ? (
          <Checkbox label="Só gratuitos (:free)" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
        ) : null}
      </div>
      {message ? <p className="text-[13px] text-warning">{message}</p> : null}
      {models ? (
        <Field label={`Modelos com resposta estruturada (${visible.length})`} htmlFor="openrouter-list">
          <Select id="openrouter-list" value={visible.some((m) => m.id === model) ? model : ""} onChange={(e) => e.target.value && setModel(e.target.value)}>
            <option value="">Escolha um modelo…</option>
            {visible.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {priceLabel(m.input, m.output)}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field
        label="ID do modelo"
        htmlFor="openrouter-model"
        error={error}
        hint={
          model
            ? `${model.endsWith(":free") ? "Gratuito: não conta no limite de gasto (20 pedidos por minuto, 50 por dia)." : `Pago: ${priceLabel(price?.input ?? null, price?.output ?? null)}.`}`
            : "Como aparece em openrouter.ai/models (ex.: fornecedor/modelo:free)."
        }
      >
        <Input id="openrouter-model" name="model" value={model} onChange={(e) => setModel(e.target.value.trim())} spellCheck={false} autoComplete="off" />
      </Field>
      {price && price.input !== null && price.output !== null ? (
        <>
          <input type="hidden" name="priceInput" value={String(price.input)} />
          <input type="hidden" name="priceOutput" value={String(price.output)} />
        </>
      ) : null}
    </div>
  );
}

export function AiProviderCard({ view }: { view: AiProviderView }) {
  const [saveState, save] = useActionState(saveAiCredentialAction, undefined);
  const [testState, test] = useActionState(testAiCredentialAction, undefined);
  const [removeState, remove] = useActionState(deleteAiCredentialAction, undefined);
  const e = (n: string) => errorsFor(saveState, n);
  const configured = view.status !== null;
  const status = view.status?.lastStatus ? STATUS[view.status.lastStatus] ?? { label: "Com erro", tone: "danger" as const } : null;
  const currentModel = view.status?.model || view.defaultModel;
  const [model, setModel] = useState(currentModel);
  const modelInfo = view.models.find((m) => m.id === model);

  return (
    <section className="surface p-5 sm:p-6" aria-labelledby={`ai-${view.provider}-title`}>
      <div className="@container flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={`ai-${view.provider}-title`} className="flex flex-wrap items-center gap-2 text-base font-semibold text-fg">
              <KeyRound className="size-4 text-fg-subtle" aria-hidden /> {view.label}
              {view.highlight ? <Badge tone="accent">{view.highlight}</Badge> : null}
            </h3>
            <p className="mt-1 text-[13px] leading-snug text-fg-muted">{view.billing}</p>
          </div>
          {configured ? status ? <Badge tone={status.tone}>{status.label}</Badge> : <Badge tone="warning">Não testada</Badge> : <Badge>Sem chave</Badge>}
        </div>

        <p className="text-xs leading-relaxed text-fg-subtle">
          <span className="text-fg-muted">Dados:</span> {view.dataPolicy}{" "}
          <a href={view.dataPolicyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-fg-muted hover:text-fg">
            política <ExternalLink className="size-3" aria-hidden />
          </a>{" "}
          ·{" "}
          <a href={view.pricingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-fg-muted hover:text-fg">
            preços <ExternalLink className="size-3" aria-hidden />
          </a>
        </p>
        {view.extra ? <p className="text-xs leading-relaxed text-fg-subtle">{view.extra}</p> : null}

        {configured ? (
          <p className="text-[13px] text-fg-muted">
            Chave cadastrada <span className="num text-fg">{view.status!.hint || "(oculta)"}</span>
            {view.hasFreePlan ? ` · plano ${view.status!.plan === "free" ? "gratuito" : "pago"}` : ""}
            {view.status!.lastError ? <span className="mt-1 block text-danger">{view.status!.lastError}</span> : null}
          </p>
        ) : (
          <p className="text-[13px] text-fg-muted">
            <a href={view.keysUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              Criar a chave de API
            </a>{" "}
            e colar aqui. Ela é conferida com o provedor, fica criptografada e nunca volta a ser exibida.
          </p>
        )}

        <form action={save} className="grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2" noValidate>
          <input type="hidden" name="provider" value={view.provider} />
          <Field
            label={configured ? "Nova chave de API (opcional)" : "Chave de API"}
            htmlFor={`ai-${view.provider}-key`}
            error={e("apiKey")}
            hint={configured ? "Deixe em branco para manter a chave atual e salvar só os ajustes." : `Começa com ${view.keyPlaceholder}`}
            className="@md:col-span-2"
          >
            <Input id={`ai-${view.provider}-key`} name="apiKey" type="password" autoComplete="new-password" spellCheck={false} placeholder={view.keyPlaceholder} />
          </Field>
          {view.hasFreePlan ? (
            <Field
              label="Plano da sua conta"
              htmlFor={`ai-${view.provider}-plan`}
              hint="No gratuito as chamadas não contam no limite de gasto; o provedor limita pedidos por minuto e por dia."
            >
              <Select id={`ai-${view.provider}-plan`} name="plan" defaultValue={view.status?.plan ?? "free"}>
                <option value="free">Gratuito (sem cartão)</option>
                <option value="paid">Pago (cobrança por uso)</option>
              </Select>
            </Field>
          ) : null}
          {view.provider === "openrouter" ? (
            <OpenRouterModelField current={view.status ? { model: view.status.model, price: view.status.price } : null} error={e("model")} />
          ) : (
            <Field
              label="Modelo padrão"
              htmlFor={`ai-${view.provider}-model`}
              hint={modelInfo ? `${modelInfo.note} ${priceLabel(modelInfo.input, modelInfo.output)}.` : undefined}
              className={view.hasFreePlan ? undefined : "@md:col-span-2"}
            >
              <Select id={`ai-${view.provider}-model`} name="model" value={model} onChange={(ev) => setModel(ev.target.value)}>
                {view.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                    {m.id === view.defaultModel ? " (padrão)" : ""}
                    {m.preview ? " (prévia)" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-2 @md:col-span-2">
            <SubmitButton variant={configured ? "secondary" : "accent"} pendingLabel="Conferindo com o provedor…">
              {configured ? "Salvar" : "Salvar e conferir a chave"}
            </SubmitButton>
            <FormMessage state={saveState} className="flex-1" />
          </div>
        </form>

        {configured ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <form action={test}>
              <input type="hidden" name="provider" value={view.provider} />
              <SubmitButton size="sm" variant="ghost" pendingLabel="Conferindo…">
                Conferir a chave de novo
              </SubmitButton>
            </form>
            <form action={remove} className="ml-auto">
              <input type="hidden" name="provider" value={view.provider} />
              <ConfirmSubmit confirmLabel="Remover a chave">Remover chave</ConfirmSubmit>
            </form>
            <FormMessage state={testState?.message ? testState : removeState} className="w-full" />
          </div>
        ) : null}
      </div>
    </section>
  );
}
