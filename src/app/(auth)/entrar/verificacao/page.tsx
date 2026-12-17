import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/modules/auth/dal";
import { logoutAction } from "@/modules/auth/actions";
import { safeNext } from "@/lib/safe-next";
import { VerifyForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const session = await getSession();
  if (!session) redirect("/entrar");
  if (!session.twoFactorPending) redirect(safeNext(next));
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Verificação em duas etapas</h1>
      <p className="mt-1 mb-7 text-sm text-fg-muted">Confirme sua identidade para concluir o acesso.</p>
      <VerifyForm next={safeNext(next)} />
      <form action={logoutAction} className="mt-6 text-center">
        <button type="submit" className="text-[13px] text-fg-subtle hover:text-fg">
          Usar outra conta
        </button>
      </form>
    </>
  );
}
