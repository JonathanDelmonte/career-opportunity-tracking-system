import type { ReactNode } from "react";
import { Logo } from "./app-shell";

interface Message {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}

/** No lugar do conteúdo da página: endereço que não existe ou falha ao abrir. */
export function PageMessage({ icon, title, description, action }: Message) {
  return (
    <div className="flex min-h-[64dvh] animate-rise flex-col items-center justify-center text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl border border-line-strong bg-ink-800 text-accent [&_svg]:size-6" aria-hidden>
        {icon}
      </span>
      <h1 className="mt-6 text-balance text-xl font-semibold tracking-tight text-fg">{title}</h1>
      <p className="mt-2 max-w-md text-balance text-sm leading-relaxed text-fg-muted">{description}</p>
      <div className="mt-7 flex flex-wrap justify-center gap-2">{action}</div>
    </div>
  );
}

/** A mesma mensagem quando não há o menu do Farol em volta. */
export function FullPageMessage(message: Message) {
  return (
    <main className="glow-top flex min-h-dvh flex-col items-center px-5 py-8">
      <Logo />
      <PageMessage {...message} />
    </main>
  );
}
