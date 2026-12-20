"use client";

import { useTransition } from "react";
import { CloudOff, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, ButtonLink } from "@/components/ui/button";
import { FullPageMessage, PageMessage } from "./page-message";

export interface ErrorPageProps {
  error: unknown;
  /** Busca a página de novo no servidor. */
  retry: () => void;
}

/** O código não explica a falha, mas é por ele que ela é achada no registro do servidor. */
const codeOf = (error: unknown) => (error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null);

export function ErrorMessage({ error, retry, isFullPage }: ErrorPageProps & { isFullPage?: boolean }) {
  const [isRetrying, startRetry] = useTransition();
  const Message = isFullPage ? FullPageMessage : PageMessage;
  const code = codeOf(error);
  return (
    <Message
      icon={<CloudOff />}
      title="Não deu para abrir esta página"
      description="Costuma ser passageiro. O que você já salvou continua salvo."
      action={
        <>
          <Button variant="accent" onClick={() => startRetry(retry)} disabled={isRetrying}>
            <RotateCw className={cn(isRetrying && "animate-spin")} aria-hidden /> Tentar de novo
          </Button>
          {isFullPage ? null : <ButtonLink href="/painel">Ir para o painel</ButtonLink>}
          {code ? <p className="mt-3 w-full text-xs text-fg-subtle">Código do erro: {code}</p> : null}
        </>
      }
    />
  );
}
