import type { Metadata } from "next";
import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { FullPageMessage } from "@/components/shell/page-message";

export const metadata: Metadata = { title: "Página não encontrada" };

export default function NotFound() {
  return (
    <FullPageMessage
      icon={<SearchX />}
      title="Esta página não existe"
      description="Confira o endereço ou volte para o início."
      action={
        <ButtonLink href="/" prefetch={false} variant="accent">
          Ir para o início
        </ButtonLink>
      }
    />
  );
}
