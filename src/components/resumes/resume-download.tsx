"use client";

import type { ComponentProps } from "react";
import { registerDownloadAction } from "@/modules/resumes/actions";
import { exportUrl, type ResumeFormat } from "@/modules/resumes/export-url";
import { DownloadLink } from "@/components/ui/download-link";

/**
 * O endereço do currículo como está agora, com a versão dele já registrada: a página a mostra na hora,
 * sem recarregar. Se o registro falhar, vale o endereço comum, que registra ao gerar o arquivo.
 */
export async function currentExportUrl(resumeId: string, format: ResumeFormat): Promise<string> {
  const versionId = await registerDownloadAction(resumeId, format).catch(() => null);
  return exportUrl(resumeId, format, versionId ?? undefined);
}

/** Baixa o currículo como está agora, nas páginas que mostram as versões ou o último download. */
export function ResumeDownload({
  resumeId,
  format,
  before,
  ...props
}: Omit<ComponentProps<typeof DownloadLink>, "href" | "before"> & {
  resumeId: string;
  format: ResumeFormat;
  /** Salva o que estiver pendente. Se devolver falso, o download não acontece. */
  before?: () => Promise<boolean>;
}) {
  return <DownloadLink href={exportUrl(resumeId, format)} before={async () => (!before || (await before())) && currentExportUrl(resumeId, format)} {...props} />;
}
