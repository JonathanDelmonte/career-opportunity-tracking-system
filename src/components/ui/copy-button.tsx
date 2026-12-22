"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button, type ButtonSize, type ButtonVariant } from "./button";

/** Copia um texto e confirma no próprio botão. `text` pode ser uma função, para ler um campo na hora do clique. */
export function CopyButton({
  text,
  label = "Copiar",
  name,
  size = "sm",
  variant = "ghost",
  className,
}: {
  text: string | (() => string);
  label?: string;
  /** O que está sendo copiado, para leitores de tela. */
  name?: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Button
      size={size}
      variant={variant}
      className={className}
      aria-label={name ? `${label}: ${name}` : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(typeof text === "string" ? text : text());
          setCopied(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check className="text-success" aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? "Copiado" : label}</span>
    </Button>
  );
}
