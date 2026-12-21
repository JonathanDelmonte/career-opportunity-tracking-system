import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { AUTOMATED_SEARCH_TERMS, hasAutomatedSearchConsent, minorWithoutGuardian } from "@/modules/operations/consent";
import { operationDraft } from "@/modules/operations/service";
import { assertProfileOwner, resolveActiveProfileId } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { OperationForm } from "@/components/operations/operation-form";

export const metadata: Metadata = { title: "Nova operação" };

export default async function NewOperationPage() {
  const user = await requireUser();
  const activeId = await resolveActiveProfileId(user.id, user.activeProfileId);
  if (!activeId) redirect("/operacoes");
  const profile = await assertProfileOwner(user.id, activeId);
  const [draft, hasConsent, minorBlocked, credentials] = await Promise.all([
    operationDraft(profile.id),
    hasAutomatedSearchConsent(user.id, profile.id),
    minorWithoutGuardian(profile.id),
    credentialStatus(user.id),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/operacoes" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Operações
      </Link>
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">Nova operação</h1>
      <p className="mb-6 mt-1.5 text-sm text-fg-muted">
        Para o perfil <span className="text-fg">{profile.label}</span>. Os campos já vêm das preferências do perfil; ajuste à vontade.
      </p>
      <OperationForm
        mode="create"
        profileId={profile.id}
        values={{ ...draft, workModes: draft.workModes, contractTypes: draft.contractTypes }}
        hasConsent={hasConsent}
        consentTerms={AUTOMATED_SEARCH_TERMS}
        minorBlocked={minorBlocked}
        keyed={Object.keys(credentials)}
        boardNames={[]}
      />
    </div>
  );
}
