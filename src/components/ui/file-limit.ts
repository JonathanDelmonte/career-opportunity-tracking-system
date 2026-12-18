"use client";

import { useState, type ChangeEvent } from "react";

/** Limite de tamanho de arquivo, calculado no servidor e repassado aos formulários. */
export interface UploadLimit {
  bytes: number;
  label: string;
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/**
 * Confere o tamanho do arquivo escolhido antes do envio. Na Vercel, um envio grande é recusado pela
 * própria plataforma antes de chegar ao servidor, e a pessoa veria só um erro genérico.
 */
export function useFileSizeLimit(limit: UploadLimit) {
  const [error, setError] = useState<string | null>(null);
  function onChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    setError(file && file.size > limit.bytes ? `O arquivo tem ${megabytes(file.size)}; o limite é ${limit.label}.` : null);
  }
  return { error, onChange };
}
