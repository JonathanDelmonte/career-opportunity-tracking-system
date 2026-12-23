"use client";

import { useState } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";
import { AiConsentForm, type AiConsentView } from "@/components/ai/consent-form";
import { Button, ButtonLink } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Drawer } from "@/components/ui/drawer";

/** O que falta, em cada perfil, para a IA ler o currículo. */
export type AiReading = { status: "ready" } | { status: "no_provider" } | { status: "no_guardian" } | { status: "no_consent"; consent: AiConsentView };

/** Liga a leitura com IA ou, se ela ainda não pode ser usada neste perfil, leva ao que falta. */
export function AiReadingOption({ ai, profileId, checked, onChange }: { ai: AiReading; profileId: string; checked: boolean; onChange: (on: boolean) => void }) {
  const [asking, setAsking] = useState(false);
  if (ai.status === "ready")
    return (
      <Switch
        label="Ler com inteligência artificial"
        help="Entende até currículos fora do padrão ou sem títulos."
        checked={checked}
        onChange={onChange}
      />
    );

  const missing = {
    no_provider: "Cadastre um provedor de IA ou volte a usar um que está pausado. Dá para começar de graça com o Groq.",
    no_guardian: "Antes, registre a autorização do responsável em Dados pessoais.",
    no_consent: "Entende até currículos fora do padrão. Você autoriza uma vez para este perfil.",
  }[ai.status];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line-strong bg-white/[0.02] p-4">
      <Sparkles className="size-[18px] shrink-0 self-start text-accent" aria-hidden />
      <div className="min-w-0 flex-1 basis-52">
        <p className="text-sm font-medium text-fg">Ler com inteligência artificial</p>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{missing}</p>
      </div>
      {ai.status === "no_provider" ? (
        <ButtonLink href="/configuracoes/provedores-ia" size="sm">
          Configurar
        </ButtonLink>
      ) : ai.status === "no_guardian" ? (
        <ButtonLink href={`/perfis/${profileId}/dados`} size="sm">
          Abrir dados
        </ButtonLink>
      ) : (
        <Button size="sm" onClick={() => setAsking(true)}>
          Autorizar
        </Button>
      )}
      {asking && ai.status === "no_consent" ? (
        <Drawer
          title="Autorizar o uso de IA"
          description={`Vale para o perfil ${ai.consent.profileLabel}, na leitura de currículos e nas outras tarefas de IA.`}
          icon={<ShieldCheck />}
          onClose={() => setAsking(false)}
        >
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6">
            <AiConsentForm view={ai.consent} />
          </div>
        </Drawer>
      ) : null}
    </div>
  );
}
