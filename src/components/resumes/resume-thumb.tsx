import type { ResumeTemplateKey } from "@/modules/resumes/config";
import type { ResumeModel } from "@/modules/resumes/model";
import { ResumeDocument } from "./resume-document";

/**
 * Começo do currículo em miniatura. É o próprio documento reduzido, e não uma imagem guardada: nunca
 * fica desatualizado. Só o que cabe na janela vai para a página, para a lista continuar leve.
 */
export function ResumeThumb({ model, template }: { model: ResumeModel; template: ResumeTemplateKey }) {
  const top: ResumeModel = {
    ...model,
    blocks: model.blocks.slice(0, 6).map((b) => (b.kind === "entries" ? { ...b, entries: b.entries.slice(0, 3) } : b)),
  };
  return (
    <div inert aria-hidden className="flex h-52 shrink-0 justify-center overflow-hidden border-b border-line bg-ink-800 pt-5">
      <div className="shrink-0 transition-transform duration-300 [zoom:0.34] group-hover:-translate-y-3">
        <ResumeDocument model={top} template={template} />
      </div>
    </div>
  );
}
