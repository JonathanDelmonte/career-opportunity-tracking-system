import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { Briefcase, CalendarDays, ChevronLeft } from "lucide-react";
import { isCountryCode } from "@/lib/countries";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import type { SearchParams } from "@/lib/search-params";
import { parseEventParams } from "@/modules/events/params";
import { parseJobParams } from "@/modules/job-search/params";
import { hasAutomatedSearchConsent, minorWithoutGuardian, SEARCH_CONSENTS } from "@/modules/operations/consent";
import { eventOperationDraft } from "@/modules/operations/event-service";
import { operationDraft } from "@/modules/operations/service";
import { assertProfileOwner, resolveActiveProfileId } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { EVENT_FORM_OPTIONS } from "@/components/operations/event-form-options";
import { EventOperationForm } from "@/components/operations/event-operation-form";
import { OperationForm } from "@/components/operations/operation-form";

export const metadata: Metadata = { title: "Nova operação" };

const KINDS = [
  { value: "JOBS", href: "/operacoes/nova", label: "Vagas", icon: Briefcase },
  { value: "EVENTS", href: "/operacoes/nova?tipo=eventos", label: "Eventos", icon: CalendarDays },
] as const;

export default async function NewOperationPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const [activeId, params] = await Promise.all([resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  if (!activeId) redirect("/operacoes");
  const profile = await assertProfileOwner(user.id, activeId);
  const kind = params.tipo === "eventos" ? "EVENTS" : "JOBS";
  const search = kind === "JOBS" && params.origem === "pesquisa" ? parseJobParams(params).criteria : null;
  // Vindo da página de um país da inteligência de mercado.
  const country = !search && typeof params.pais === "string" && isCountryCode(params.pais.toUpperCase()) ? params.pais.toUpperCase() : null;
  const [hasConsent, minorBlocked, credentials] = await Promise.all([
    hasAutomatedSearchConsent(user.id, profile.id, kind),
    minorWithoutGuardian(profile.id),
    credentialStatus(user.id),
  ]);
  const common = { mode: "create" as const, profileId: profile.id, hasConsent, consentTerms: SEARCH_CONSENTS[kind].terms, minorBlocked, keyed: Object.keys(credentials) };
  // A busca de eventos na web só entra marcada quando já existe a chave.
  const events = kind === "EVENTS" ? await eventOperationDraft(profile.id, parseEventParams(params)) : null;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/operacoes" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Operações
      </Link>
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">Nova operação</h1>
      <p className="mt-1.5 text-sm text-fg-muted">
        Para o perfil <span className="text-fg">{profile.label}</span>.{" "}
        {events?.name || search ? "Os campos já vêm da busca que você fez; ajuste à vontade." : "Os campos já vêm das preferências do perfil; ajuste à vontade."}
      </p>
      <nav aria-label="Tipo de operação" className="mb-6 mt-4 flex gap-1.5">
        {KINDS.map(({ value, href, label, icon: Icon }) => (
          <Link
            key={value}
            href={href}
            aria-current={value === kind ? "page" : undefined}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-[10px] border px-4 text-sm transition-colors",
              value === kind ? "border-accent/60 bg-accent/[0.12] font-medium text-fg" : "border-line-strong bg-ink-850 text-fg-muted hover:border-white/25 hover:text-fg",
            )}
          >
            <Icon className={cn("size-4", value === kind ? "text-accent" : "text-fg-subtle")} aria-hidden /> {label}
          </Link>
        ))}
      </nav>
      {events ? <EventOperationForm {...common} {...EVENT_FORM_OPTIONS} values={events} /> : <OperationForm {...common} values={await operationDraft(profile.id, { country, search })} boardNames={[]} />}
    </div>
  );
}
