import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { hasAutomatedSearchConsent, minorWithoutGuardian, SEARCH_CONSENTS } from "@/modules/operations/consent";
import { eventOperationValues } from "@/modules/operations/event-service";
import { boardLabels, getOwnedOperation, operationValues } from "@/modules/operations/service";
import { NotFoundError } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { boardUrl } from "@/modules/sources/boards";
import { Notice } from "@/components/ui/layout";
import { EVENT_FORM_OPTIONS } from "@/components/operations/event-form-options";
import { EventOperationForm } from "@/components/operations/event-operation-form";
import { OperationForm } from "@/components/operations/operation-form";
import { TermsPanel } from "@/components/ai/terms-panel";

export const metadata: Metadata = { title: "Editar operação" };
// As sugestões de termos pedidas aqui rodam logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

export default async function EditOperationPage({ params, searchParams }: { params: Promise<{ operationId: string }>; searchParams: Promise<{ copia?: string; termos?: string; adicionados?: string; fora?: string }> }) {
  const [{ operationId }, { copia, termos, adicionados, fora }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  let op;
  try {
    op = await getOwnedOperation(user.id, operationId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [labels, hasConsent, minorBlocked, credentials] = await Promise.all([
    boardLabels(op.boards),
    hasAutomatedSearchConsent(user.id, op.profileId, op.kind),
    minorWithoutGuardian(op.profileId),
    credentialStatus(user.id),
  ]);
  const events = op.kind === "EVENTS";
  const common = {
    mode: "edit" as const,
    profileId: op.profileId,
    operationId: op.id,
    hasConsent,
    consentTerms: SEARCH_CONSENTS[op.kind].terms,
    minorBlocked,
    keyed: Object.keys(credentials),
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/operacoes/${op.id}`} className="-ml-1 mb-2 inline-flex min-h-8 max-w-full items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4 shrink-0" aria-hidden /> <span className="truncate">{op.name}</span>
      </Link>
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">Editar operação</h1>
      <p className="mb-6 mt-1.5 text-sm text-fg-muted">
        Perfil <span className="text-fg">{op.profile.label}</span>. Ao salvar, a próxima rodada reavalia {events ? "os eventos" : "as vagas"} com os critérios novos.
      </p>
      {copia ? (
        <Notice tone="accent" className="mb-4">
          Cópia criada pausada. Ajuste o que precisar e retome em Operações quando quiser que ela rode.
        </Notice>
      ) : null}
      {adicionados ? (
        <Notice tone="success" className="mb-4">
          {Number(adicionados) === 1 ? "1 termo adicionado" : `${Number(adicionados) || 0} termos adicionados`} à operação.
          {fora ? " Alguns ficaram de fora pelo limite de termos." : ""} A próxima rodada já usa os termos novos.
        </Notice>
      ) : null}
      {events ? (
        <EventOperationForm {...common} {...EVENT_FORM_OPTIONS} values={eventOperationValues(op)} />
      ) : (
        <>
          <TermsPanel userId={user.id} operation={{ id: op.id, profileId: op.profileId, keywords: op.keywords, excludedKeywords: op.excludedKeywords }} />
          <OperationForm
            // Termos adicionados pela IA mudam a operação: o formulário recomeça com os valores novos.
            key={termos ?? "form"}
            {...common}
            values={{ ...operationValues(op), boards: op.boards.map(boardUrl) }}
            boardNames={op.boards.map((b) => ({ url: boardUrl(b), label: labels[b] ?? b }))}
          />
        </>
      )}
    </div>
  );
}
