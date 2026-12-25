import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { getSession } from "@/modules/auth/dal";
import { registrationOpen } from "@/modules/auth/service";
import { safeNext } from "@/lib/safe-next";
import { LoginForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; conta?: string }> }) {
  const { next, conta } = await searchParams;
  const target = safeNext(next);
  const session = await getSession();
  if (session && !session.twoFactorPending) redirect(target);
  const { open, firstUser } = await registrationOpen();
  // Sem nenhuma conta, o link leva às instruções de como liberar o primeiro cadastro.
  const canRegister = open || firstUser;
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Entrar</h1>
      <p className="mt-1 mb-7 text-sm text-fg-muted">Acesse sua conta para continuar.</p>
      {conta === "excluida" ? (
        <p role="status" className="mb-6 rounded-lg border border-success/25 bg-success/[0.06] px-3 py-2 text-[13px] text-success">
          Conta excluída. Todos os perfis, currículos e documentos foram apagados.
        </p>
      ) : null}
      <LoginForm next={target} />
      {canRegister ? (
        <p className="mt-6 text-center text-[13px] text-fg-subtle">
          Ainda não tem conta?{" "}
          <Link href="/cadastro" className="text-fg hover:text-accent">
            Criar conta
          </Link>
        </p>
      ) : null}
    </>
  );
}
