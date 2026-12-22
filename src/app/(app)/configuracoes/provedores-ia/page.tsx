import type { Metadata } from "next";
import Link from "next/link";
import { Gauge, Info, Sparkles } from "lucide-react";
import { formatDate } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { monthUsage, nextMonthStart } from "@/modules/ai/budget";
import { formatUsd } from "@/modules/ai/catalog";
import { aiConsentViews, aiProviderPageData } from "@/modules/ai/views";
import { AiProviderCard } from "@/components/ai/provider-card";
import { AiSettingsForm } from "@/components/ai/settings-form";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";

export const metadata: Metadata = { title: "Provedores de IA" };

export default async function AiProvidersPage() {
  const user = await requireUser();
  const [data, usage, consents] = await Promise.all([aiProviderPageData(user.id), monthUsage(user.id), aiConsentViews(user.id)]);
  const configured = data.creds.length > 0;
  const limit = usage.limitMicroUsd;
  const used = usage.spentMicroUsd + usage.reservedMicroUsd;
  const pct = limit > 0 ? (used / limit) * 100 : used > 0 ? 100 : 0;
  const authorized = consents.filter((c) => c.grantedAt);

  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Provedores de IA"
        description="A IA lê currículos importados, analisa vagas, monta currículos personalizados e cartas e sugere termos de busca, sempre a partir dos dados reais do perfil. Você usa a sua própria chave: cada provedor cobra direto de você (ou nada, nos planos gratuitos)."
      />
      <div className="flex max-w-4xl flex-col gap-6">
        {!configured ? (
          <Notice tone="accent" icon={<Sparkles />} title="Para começar sem pagar nada">
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>
                Crie uma conta gratuita no Groq (sem cartão) e gere uma chave em{" "}
                <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                  console.groq.com/keys
                </a>
                .
              </li>
              <li>Cole a chave no cartão do Groq abaixo, com o plano “Gratuito”.</li>
              <li>Autorize o uso de IA no perfil (abaixo ou na página de uma vaga) e peça a análise de uma vaga.</li>
            </ol>
            <p className="mt-2">
              Para currículos e cartas, que pedem textos maiores, some um modelo gratuito do OpenRouter ou uma chave paga. Trocar de provedor depois é só trocar a chave.
            </p>
          </Notice>
        ) : null}

        <Panel
          title="Consumo deste mês"
          actions={
            <Link href="/configuracoes/provedores-ia/consumo" className={buttonClass("ghost", "sm")}>
              <Gauge aria-hidden /> Ver chamadas
            </Link>
          }
        >
          <div className="flex flex-col gap-3 text-[13px] text-fg-muted">
            <p>
              <span className="num text-lg font-semibold text-fg">{formatUsd(usage.spentMicroUsd)}</span> de {limit > 0 ? formatUsd(limit) : "US$ 0 (só gratuitos)"}
              {usage.reservedMicroUsd > 0 ? ` · ${formatUsd(usage.reservedMicroUsd)} reservados em chamadas em andamento` : ""} · {usage.calls}{" "}
              {usage.calls === 1 ? "chamada" : "chamadas"}
            </p>
            <Meter value={pct} label="Gasto do mês em relação ao limite" tone={pct >= 90 ? "warning" : "accent"} />
            <p className="text-xs text-fg-subtle">
              O limite renova em {formatDate(nextMonthStart())} (mês em UTC). Chamadas de planos gratuitos não contam. Cada resultado guarda o provedor, o modelo, os
              tokens e o custo.
            </p>
          </div>
        </Panel>

        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-fg">Chaves dos provedores</h2>
          {data.providers.map((v) => (
            <AiProviderCard key={v.provider} view={v} />
          ))}
        </div>

        <Panel title="Limites e rotas" description="Quanto a IA pode gastar e qual modelo faz cada tarefa.">
          <AiSettingsForm view={data.form} />
        </Panel>

        <Panel
          title="Autorização por perfil"
          description="Sem a autorização do perfil, nada dele é enviado à IA. Perfis de menor de idade precisam também da autorização do responsável."
          actions={
            <Link href="/configuracoes/privacidade#ia" className={buttonClass("ghost", "sm")}>
              Gerenciar
            </Link>
          }
          bodyClassName="p-0"
        >
          <ul className="divide-y divide-line">
            {consents.map((c) => (
              <li key={c.profileId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                <span className="text-fg">{c.profileLabel}</span>
                {c.grantedAt ? (
                  <Badge tone="success">Autorizado em {c.grantedAt}</Badge>
                ) : c.blockedByGuardian ? (
                  <Badge tone="warning">Falta a autorização do responsável</Badge>
                ) : (
                  <Badge>Não autorizado</Badge>
                )}
              </li>
            ))}
          </ul>
          {authorized.length === 0 ? (
            <p className="border-t border-line px-5 py-3 text-xs text-fg-subtle">Autorize em Configurações › Privacidade ou direto na página de uma vaga.</p>
          ) : null}
        </Panel>

        <Notice icon={<Info />} title="Fora desta versão">
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>
              <span className="text-fg">Google Gemini (direto):</span> no plano gratuito da API, o Google pode usar o conteúdo enviado para melhorar os produtos, inclusive
              com revisão humana. Os modelos Gemini continuam acessíveis pelo OpenRouter, que só encaminha a provedores sem retenção nem treino.
            </li>
            <li>
              <span className="text-fg">Modelos locais (Ollama):</span> exigem um computador ligado com o modelo instalado e não rodam na hospedagem gratuita. Ficam para
              uma próxima etapa.
            </li>
            <li>
              <span className="text-fg">Assinaturas de chat</span> (planos pagos do Claude, do ChatGPT ou do Gemini) não incluem créditos de API: o uso pela plataforma é
              cobrado à parte.
            </li>
          </ul>
        </Notice>
      </div>
    </>
  );
}
