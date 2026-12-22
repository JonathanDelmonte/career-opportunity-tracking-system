import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { safeNext } from "@/lib/safe-next";
import { requireUser } from "@/modules/auth/dal";
import { logoutAction } from "@/modules/auth/actions";
import { hasCurrentPrivacyConsent, PRIVACY_POLICY_VERSION, privacyPolicyChanges } from "@/modules/auth/consent";
import { PrivacyConsentForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Política de privacidade" };

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await requireUser();
  const { next } = await searchParams;
  const target = safeNext(next);
  if (await hasCurrentPrivacyConsent(user.id)) redirect(target);
  const accepted = await prisma.consent.findMany({ where: { userId: user.id, kind: "privacy_policy" }, select: { version: true } });
  const previous = accepted.length > 0;
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Antes de continuar</h1>
      <p className={`mt-1 text-sm text-fg-muted ${previous ? "mb-3" : "mb-6"}`}>
        {previous
          ? `A política de privacidade foi atualizada (versão ${PRIVACY_POLICY_VERSION}). Leia o que mudou e confirme para continuar.`
          : `Olá, ${user.name.split(" ")[0]}. Sua conta foi criada pelo administrador desta instalação. Para usar o Farol, leia e aceite a política de privacidade (versão ${PRIVACY_POLICY_VERSION}).`}
      </p>
      {previous ? (
        <ul className="mb-6 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-fg-muted">
          {privacyPolicyChanges(accepted.map((c) => c.version)).map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      ) : null}
      <PrivacyConsentForm next={target} />
      <form action={logoutAction} className="mt-6 text-center">
        <button type="submit" className="text-[13px] text-fg-subtle hover:text-fg">
          Sair sem aceitar
        </button>
      </form>
    </>
  );
}
