export type ResumeFormat = "pdf" | "docx";

/** Endereço para baixar um currículo, como está agora ou numa versão guardada. */
export const exportUrl = (resumeId: string, format: ResumeFormat, versionId?: string) =>
  `/api/v1/resumes/${resumeId}/export?format=${format}${versionId ? `&version=${versionId}` : ""}`;
