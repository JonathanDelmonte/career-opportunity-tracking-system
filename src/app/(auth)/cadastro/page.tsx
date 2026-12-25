import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { getSession } from "@/modules/auth/dal";
import { registrationOpen } from "@/modules/auth/service";
import { SignupForm } from "@/components/auth/forms";
import { Notice } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Criar conta" };

export default async function SignupPage() {
  const session = await getSession();
  if (session && !session.twoFactorPending) redirect("/painel");
  const { open, firstUser, inviteRequired } = await registrationOpen();
  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">Criar conta</h1>
      <p className="mt-1 mb-7 text-sm text-fg-muted">
        {firstUser ? "Esta será a conta administradora desta instalação." : "Crie sua conta para começar."}
      </p>
      {open ? (
        <SignupForm inviteRequired={inviteRequired} />
      ) : firstUser ? (
        <Notice tone="neutral" icon={<Lock />} title="Cadastro aguardando configuração">
          Para criar a primeira conta neste endereço público, defina a variável INVITE_CODE (um código de convite com
          pelo menos 12 caracteres) e publique de novo. Quem administra o servidor também pode criar a conta com npm run
          user:create.
        </Notice>
      ) : (
        <Notice tone="neutral" icon={<Lock />} title="Cadastro fechado">
          Esta instalação não aceita novos cadastros. O administrador pode habilitá-los com INVITE_CODE (cadastro só com
          código de convite) ou ALLOW_REGISTRATION=true (cadastro aberto).
        </Notice>
      )}
      <p className="mt-6 text-center text-[13px] text-fg-subtle">
        Já tem conta?{" "}
        <Link href="/entrar" className="text-fg hover:text-accent">
          Entrar
        </Link>
      </p>
    </>
  );
}
