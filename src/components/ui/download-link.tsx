"use client";

import { useEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";

/**
 * Link que baixa um arquivo gerado na hora. O navegador só reage quando o arquivo fica pronto, então o
 * próprio botão avisa que o pedido foi feito (e ignora cliques repetidos por um instante).
 * `before`: algo a concluir antes de baixar, como salvar; se devolver falso, o download não acontece.
 */
export function DownloadLink({
  href,
  before,
  icon = <Download aria-hidden />,
  onClick,
  children,
  ...props
}: Omit<ComponentProps<"a">, "href"> & { href: string; before?: () => Promise<boolean>; icon?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = async (e: MouseEvent<HTMLAnchorElement>) => {
    if (busy) return e.preventDefault();
    onClick?.(e);
    setBusy(true);
    if (before) {
      e.preventDefault();
      if (await before()) {
        const link = document.createElement("a");
        link.href = href;
        link.download = "";
        link.click();
      }
    }
    timer.current = setTimeout(() => setBusy(false), 2500);
  };

  return (
    <a href={href} download onClick={start} aria-busy={busy} {...props}>
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {children}
    </a>
  );
}
