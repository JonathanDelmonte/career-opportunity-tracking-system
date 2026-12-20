import { PencilLine, Sparkles, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { ButtonLink } from "@/components/ui/button";

/** Perfil ainda sem conteúdo: o currículo sairia só com o nome. Mostra os dois caminhos para resolver. */
export function EmptyProfile({ profileId, className }: { profileId: string; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-4 rounded-2xl border border-accent/25 bg-accent/[0.05] p-5", className)}>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent" aria-hidden>
        <Sparkles className="size-5" />
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-[15px] font-medium text-fg">Falta conteúdo para o currículo</p>
        <p className="mt-0.5 text-sm leading-snug text-fg-muted">Ele é montado com o que está no perfil. Traga de um currículo que já existe ou preencha aos poucos.</p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>a]:flex-1">
        <ButtonLink href={`/curriculos/importar?perfil=${profileId}`} variant="accent">
          <Upload aria-hidden /> Importar
        </ButtonLink>
        <ButtonLink href={`/perfis/${profileId}`}>
          <PencilLine aria-hidden /> Preencher
        </ButtonLink>
      </div>
    </div>
  );
}
