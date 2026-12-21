import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { AUTOMATED_SEARCH_TERMS, hasAutomatedSearchConsent, minorWithoutGuardian } from "@/modules/operations/consent";
import { boardLabels, getOwnedOperation, operationValues } from "@/modules/operations/service";
import { NotFoundError } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { boardUrl } from "@/modules/sources/boards";
import { Notice } from "@/components/ui/layout";
import { OperationForm } from "@/components/operations/operation-form";

export const metadata: Metadata = { title: "Editar operação" };

export default async function EditOperationPage({ params, searchParams }: { params: Promise<{ operationId: string }>; searchParams: Promise<{ copia?: string }> }) {
  const [{ operationId }, { copia }] = await Promise.all([params, searchParams]);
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
    hasAutomatedSearchConsent(user.id, op.profileId),
    minorWithoutGuardian(op.profileId),
    credentialStatus(user.id),
  ]);
  const values = operationValues(op);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/operacoes/${op.id}`} className="-ml-1 mb-2 inline-flex min-h-8 max-w-full items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4 shrink-0" aria-hidden /> <span className="truncate">{op.name}</span>
      </Link>
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">Editar operação</h1>
      <p className="mb-6 mt-1.5 text-sm text-fg-muted">
        Perfil <span className="text-fg">{op.profile.label}</span>. Ao salvar, a próxima rodada reavalia as vagas com os critérios novos.
      </p>
      {copia ? (
        <Notice tone="accent" className="mb-4">
          Cópia criada pausada. Ajuste o que precisar e retome em Operações quando quiser que ela rode.
        </Notice>
      ) : null}
      <OperationForm
        mode="edit"
        profileId={op.profileId}
        operationId={op.id}
        values={{ ...values, boards: op.boards.map(boardUrl) }}
        hasConsent={hasConsent}
        consentTerms={AUTOMATED_SEARCH_TERMS}
        minorBlocked={minorBlocked}
        keyed={Object.keys(credentials)}
        boardNames={op.boards.map((b) => ({ url: boardUrl(b), label: labels[b] ?? b }))}
      />
    </div>
  );
}
