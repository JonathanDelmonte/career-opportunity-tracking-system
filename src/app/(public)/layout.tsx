import type { ReactNode } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Logo } from "@/components/shell/app-shell";

export default async function PublicLayout({ children }: { children: ReactNode }) {
  // O nonce da CSP muda a cada requisição: numa página estática, o navegador bloquearia todos os scripts.
  await connection();
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-5">
          {/* "/" só existe como redirecionamento no proxy, que não atende pré-carregamentos: sem prefetch. */}
          <Link href="/" prefetch={false} aria-label="Farol — início">
            <Logo />
          </Link>
          <Link href="/entrar" className="text-[13px] text-fg-muted hover:text-fg">
            Entrar
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12">{children}</main>
    </div>
  );
}
