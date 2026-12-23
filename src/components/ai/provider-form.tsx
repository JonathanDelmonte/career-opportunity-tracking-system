"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import type { FormState } from "@/lib/forms";
import type { AiProvider, ModelInfo } from "@/modules/ai/catalog";
import { loadModelsAction, type ModelOption } from "@/modules/ai/provider-actions";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { SubmitButton, errorsFor } from "@/components/ui/form-controls";

export interface AiProviderView {
  provider: AiProvider;
  label: string;
  keysUrl: string;
  pricingUrl: string;
  dataPolicyUrl: string;
  dataPolicy: string;
  billing: string;
  keyPlaceholder: string;
  keyHint: string;
  plans: { free: string; paid: string } | null;
  defaultModel: string;
  /** Vazio = a lista vem do provedor ou do servidor da pessoa. */
  models: ModelInfo[];
  /** Para que serve, numa frase. */
  highlight: string;
  extra?: string;
  /** O que o servidor próprio alcança nesta instalação. */
  addressHint?: string;
  status: null | {
    hint: string;
    plan: "free" | "paid";
    /** O modelo em uso não cobra. */
    free: boolean;
    model: string;
    modelLabel: string;
    price: { input: number; output: number } | null;
    accountId: string;
    baseUrl: string;
    contextTokens: number | null;
    lastStatus: string | null;
    lastError: string | null;
    paused: boolean;
    /** Quando a cota volta, se o provedor avisou que ela acabou. */
    quotaBack: string | null;
    today: { used: number; max: number; unit: "requests" | "neurons"; model: string | null } | null;
  };
}

const usd = (n: number) => `US$ ${n.toLocaleString("pt-BR", { maximumFractionDigits: n < 1 ? 3 : 2 })}`;

function priceLabel(input: number | null | undefined, output: number | null | undefined) {
  if (input === null || input === undefined || output === null || output === undefined) return "preço variável";
  if (input === 0 && output === 0) return "grátis";
  return `${usd(input)} / ${usd(output)} por milhão de tokens (entrada/saída)`;
}

function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent hover:underline">
      {children} <ExternalLink className="size-3" aria-hidden />
    </a>
  );
}

/** Escolha do modelo onde a lista é ao vivo: carrega, mostra os que servem e aceita o nome digitado. */
function LiveModelField({ view, id, plan, error }: { view: AiProviderView; id: string; plan: "free" | "paid"; error?: string[] }) {
  const own = view.provider === "compatible";
  const router = view.provider === "openrouter";
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [model, setModel] = useState(view.status?.model || view.defaultModel);
  const [onlyFree, setOnlyFree] = useState(true);
  const known = models?.find((m) => m.id === model);
  const price = known ?? (view.status?.model === model ? view.status.price : null);
  const visible = (models ?? []).filter((m) => !router || !onlyFree || m.free);

  const load = (form: HTMLFormElement) =>
    start(async () => {
      const res = await loadModelsAction(new FormData(form));
      setProblem(res.ok ? (res.models.length ? null : own ? "O servidor respondeu, mas não listou nenhum modelo." : "Nenhum modelo com resposta estruturada na lista agora.") : res.message);
      if (!res.ok) return;
      setModels(res.models);
      if (!model && res.models.length === 1) setModel(res.models[0]!.id);
    });

  const hint = own
    ? "Como o servidor o chama (ex.: qwen3:14b)."
    : router
      ? !model
        ? "Como aparece em openrouter.ai/models (ex.: fornecedor/modelo:free)."
        : model.endsWith(":free")
          ? "Gratuito: não conta no limite de gasto (20 pedidos por minuto, 50 por dia)."
          : `Pago: ${priceLabel(price?.input, price?.output)}.`
      : plan === "free"
        ? "Sai dos créditos gratuitos do mês, se o modelo entrar neles."
        : price
          ? `${priceLabel(price.input, price.output)}. Ao salvar, o Farol reserva pelo provedor mais caro que pode atender.`
          : "O preço é lido na Vercel ao salvar.";

  return (
    <div className="flex flex-col gap-3 @md:col-span-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={(e) => load(e.currentTarget.form!)}>
          <RefreshCw className={pending ? "animate-spin" : undefined} aria-hidden /> {models ? "Atualizar lista" : own ? "Ver os modelos do servidor" : "Ver os modelos"}
        </Button>
        {router && models ? <Checkbox label="Só gratuitos (:free)" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> : null}
      </div>
      {problem ? (
        <p role="status" className="text-[13px] text-warning">
          {problem}
        </p>
      ) : null}
      {visible.length ? (
        <Field label={own ? `Modelos do servidor (${visible.length})` : `Modelos com resposta estruturada (${visible.length})`} htmlFor={`${id}-list`}>
          <Select id={`${id}-list`} value={visible.some((m) => m.id === model) ? model : ""} onChange={(e) => e.target.value && setModel(e.target.value)}>
            <option value="">Escolha um modelo…</option>
            {visible.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {own ? "" : ` — ${priceLabel(m.input, m.output)}`}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field label="Modelo" htmlFor={id} error={error} hint={hint}>
        <Input id={id} name="model" value={model} onChange={(e) => setModel(e.target.value.trim())} spellCheck={false} autoCapitalize="none" autoComplete="off" />
      </Field>
    </div>
  );
}

/** Cadastro ou ajuste de um provedor. Os campos guardam o que foi digitado se o provedor recusar algo. */
export function ProviderForm({ view, state, action }: { view: AiProviderView; state: FormState; action: (fd: FormData) => void }) {
  const saved = view.status;
  const own = view.provider === "compatible";
  const id = (name: string) => `ai-${view.provider}-${name}`;
  const error = (name: string) => errorsFor(state, name);
  const [apiKey, setApiKey] = useState("");
  const [plan, setPlan] = useState<"free" | "paid">(saved?.plan ?? "free");
  const [model, setModel] = useState(saved?.model || view.defaultModel);
  const [accountId, setAccountId] = useState(saved?.accountId ?? "");
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? "");
  const [context, setContext] = useState(saved?.contextTokens ? String(saved.contextTokens) : "");
  const [price, setPrice] = useState({ input: saved?.price?.input.toLocaleString("pt-BR") ?? "", output: saved?.price?.output.toLocaleString("pt-BR") ?? "" });
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    if (state?.ok) {
      setApiKey("");
      if (saved?.contextTokens) setContext(String(saved.contextTokens));
    }
  }
  const chosen = view.models.find((m) => m.id === model);

  return (
    <form action={action} className="@container" noValidate>
      <input type="hidden" name="provider" value={view.provider} />
      <input type="hidden" name="intent" value="save" />
      <div className="grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2">
        {own ? (
          <Field label="Endereço do servidor" htmlFor={id("address")} error={error("baseUrl")} hint={view.addressHint} className="@md:col-span-2">
            <Input
              id={id("address")}
              name="baseUrl"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://localhost:11434/v1"
              inputMode="url"
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="off"
            />
          </Field>
        ) : null}
        {view.provider === "cloudflare" ? (
          <Field label="Account ID" htmlFor={id("account")} error={error("accountId")} hint="Os 32 caracteres que identificam a sua conta." className="@md:col-span-2">
            <Input id={id("account")} name="accountId" value={accountId} onChange={(e) => setAccountId(e.target.value.trim())} spellCheck={false} autoCapitalize="none" autoComplete="off" />
          </Field>
        ) : null}
        <Field
          label={saved?.hint ? "Nova chave de API (opcional)" : own ? "Chave de API (opcional)" : "Chave de API"}
          htmlFor={id("key")}
          error={error("apiKey")}
          hint={saved?.hint ? "Deixe em branco para manter a atual." : `${view.keyHint}.`}
          className="@md:col-span-2"
        >
          <Input
            id={id("key")}
            name="apiKey"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="new-password"
            spellCheck={false}
            placeholder={view.keyPlaceholder}
          />
        </Field>
        {view.plans ? (
          <Field
            label={own ? "Quem paga pelo uso" : "Plano da sua conta"}
            htmlFor={id("plan")}
            hint={plan === "free" ? "As chamadas não contam no limite de gasto do Farol." : "Cada chamada conta no limite de gasto do mês."}
          >
            <Select id={id("plan")} name="plan" value={plan} onChange={(e) => setPlan(e.target.value === "paid" ? "paid" : "free")}>
              <option value="free">{view.plans.free}</option>
              <option value="paid">{view.plans.paid}</option>
            </Select>
          </Field>
        ) : null}
        {own ? (
          <Field
            label="Contexto do modelo, em tokens (opcional)"
            htmlFor={id("context")}
            error={error("contextTokens")}
            hint="O Ollama e o LM Studio informam na conferência. Em outro servidor, digite o valor com que o modelo foi carregado."
          >
            <Input id={id("context")} name="contextTokens" value={context} onChange={(e) => setContext(e.target.value)} inputMode="numeric" autoComplete="off" />
          </Field>
        ) : null}
        {own && plan === "paid" ? (
          <>
            {(["input", "output"] as const).map((side) => (
              <Field
                key={side}
                label={side === "input" ? "Preço da entrada (US$ por milhão)" : "Preço da saída (US$ por milhão)"}
                htmlFor={id(`price-${side}`)}
                error={side === "input" ? error("priceInput") : undefined}
                hint={side === "input" ? "Está na página de preços do serviço." : undefined}
              >
                <Input
                  id={id(`price-${side}`)}
                  name={side === "input" ? "priceInput" : "priceOutput"}
                  value={price[side]}
                  onChange={(e) => setPrice({ ...price, [side]: e.target.value })}
                  inputMode="decimal"
                  autoComplete="off"
                />
              </Field>
            ))}
          </>
        ) : null}
        {view.models.length ? (
          <Field
            label="Modelo padrão"
            htmlFor={id("model")}
            hint={chosen ? `${chosen.note} ${view.plans && plan === "free" ? "" : `${priceLabel(chosen.input, chosen.output)}.`}` : undefined}
            className={view.plans ? undefined : "@md:col-span-2"}
          >
            <Select id={id("model")} name="model" value={model} onChange={(e) => setModel(e.target.value)}>
              {view.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.id === view.defaultModel ? " (padrão)" : ""}
                  {m.preview ? " (prévia)" : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <LiveModelField view={view} id={id("model")} plan={plan} error={error("model")} />
        )}
        <div className="@md:col-span-2">
          <SubmitButton variant={saved ? "secondary" : "accent"} pendingLabel={own ? "Testando o modelo…" : "Conferindo com o provedor…"}>
            {saved ? "Salvar" : own ? "Salvar e testar o servidor" : "Salvar e conferir a chave"}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}

/** Cobrança, tratamento dos dados e onde criar a chave. */
export function ProviderFacts({ view }: { view: AiProviderView }) {
  return (
    <div className="flex flex-col gap-2 text-[13px] leading-relaxed text-fg-muted">
      <p>{view.billing}</p>
      {view.extra ? <p>{view.extra}</p> : null}
      <p>
        <span className="text-fg">Seus dados:</span> {view.dataPolicy}
      </p>
      {view.keysUrl ? (
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Outside href={view.keysUrl}>Criar a chave</Outside>
          <Outside href={view.pricingUrl}>Preços e modelos</Outside>
          <Outside href={view.dataPolicyUrl}>Política de dados</Outside>
        </p>
      ) : null}
    </div>
  );
}
