"use client";

import NextLink, { useLinkStatus } from "next/link";
import { useEffect, type ComponentProps } from "react";

/**
 * Link interno. Toda tela do Farol é montada na hora, com os dados da pessoa: pré-carregar cada link visível gastaria uma
 * chamada ao servidor por link (dezenas a cada visita) sem adiantar nada. No lugar, o clique acende a barra do topo até a tela chegar.
 */
export default function Link({ children, prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={prefetch} {...props}>
      {children}
      <Pending />
    </NextLink>
  );
}

function Pending() {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const root = document.documentElement;
    root.dataset.navigating = "";
    return () => {
      delete root.dataset.navigating;
    };
  }, [pending]);
  return null;
}
