import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PageMessage } from "@/components/shell/page-message";

export default function NotFound() {
  return (
    <PageMessage
      icon={<SearchX />}
      title="Isto não está mais aqui"
      description="Pode ter sido excluído, ou o endereço está errado."
      action={
        <ButtonLink href="/painel" variant="accent">
          Ir para o painel
        </ButtonLink>
      }
    />
  );
}
