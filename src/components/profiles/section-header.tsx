import type { ReactNode } from "react";

/**
 * Título de uma seção do perfil: ícone, o que é, e a ação principal à direita. Abaixo de `lg` o
 * botão de seções, logo acima, já mostra o ícone e o nome: aqui ficam só a explicação e a ação.
 */
export function SectionHeader({
  id,
  icon,
  title,
  description,
  action,
  secondary = false,
}: {
  id?: string;
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  /** Segunda lista da mesma página: título menor, sem ícone. */
  secondary?: boolean;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
      {icon && !secondary ? (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent max-lg:hidden [&_svg]:size-5" aria-hidden>
          {icon}
        </span>
      ) : null}
      <div className="relative min-w-0 flex-1 basis-44">
        <h2 id={id} tabIndex={-1} className={secondary ? "text-base font-semibold tracking-tight text-fg outline-none" : "text-lg font-semibold leading-tight tracking-tight text-fg outline-none max-lg:sr-only"}>
          {title}
        </h2>
        {description ? <p className="mt-0.5 max-w-2xl text-sm leading-snug text-fg-subtle">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
