import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Provedores de IA" };

// Provedores previstos para a fase 3. Nenhum está integrado ainda: a lista só informa onde
// cada chave de API é obtida.
const PROVIDERS = [
  { name: "Anthropic (Claude)", console: "console.anthropic.com" },
  { name: "OpenAI", console: "platform.openai.com" },
  { name: "Google (Gemini API)", console: "aistudio.google.com" },
];

export default function AiProvidersPage() {
  return (
    <ModuleUnavailable moduleKey="ai" eyebrow="Configurações" title="Provedores de IA">
      <Panel
        title="Provedores previstos"
        description="Assinaturas de chat (os planos pagos do Claude, do ChatGPT ou do Gemini) não incluem créditos de API: o uso pela plataforma é cobrado à parte, por consumo, na conta de API do provedor."
        bodyClassName="p-0"
      >
        <ul className="divide-y divide-line">
          {PROVIDERS.map((p) => (
            <li key={p.name} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] text-fg">{p.name}</span>
                <span className="block text-xs text-fg-subtle">Chave de API obtida em {p.console}</span>
              </span>
              <Badge>Não configurado</Badge>
            </li>
          ))}
        </ul>
        <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-fg-subtle">
          Quando a integração for liberada, a chave será guardada criptografada (AES-256-GCM, como os demais dados sensíveis), nunca exibida de
          volta, e poderá ser removida a qualquer momento.
        </p>
      </Panel>
    </ModuleUnavailable>
  );
}
