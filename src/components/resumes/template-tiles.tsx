"use client";

import { RESUME_TEMPLATES, TEMPLATE_INFO, type ResumeTemplateKey } from "@/modules/resumes/config";
import { ChoiceGroup } from "@/components/ui/choice";

const INK = "#1c2430";
const SOFT = "#98a2b0";
const TEXT = "#ccd2da";
const LINK = "#4a82dd";
const TEAL = "#0e9aab";

/** Traço do desenho: x, y, largura, altura e cor, numa folha de 96 × 124. */
type Bar = [x: number, y: number, width: number, height: number, fill: string];

const text = (y: number, ...widths: number[]): Bar[] => widths.map((w, i) => [11, y + i * 5, w, 2.2, TEXT]);
const at = (ys: number[], part: (y: number) => Bar[]) => ys.flatMap(part);

const SKETCH: Record<ResumeTemplateKey, Bar[]> = {
  PROFESSIONAL: [
    [11, 12, 50, 6, INK],
    [11, 21.5, 32, 2.2, SOFT],
    [11, 26.5, 58, 2, TEXT],
    ...at([37, 67, 97], (y) => [[11, y, 24, 2.8, INK], [11, y + 4.8, 74, 0.8, SOFT], [11, y + 9, 34, 2.4, SOFT], [72, y + 9, 13, 2.4, LINK], ...text(y + 14, 74, 60)]),
  ],
  CLASSIC: [
    [25, 12, 46, 5, INK],
    [33, 20.5, 30, 2.2, SOFT],
    [21, 26, 54, 2, TEXT],
    ...at([37, 67, 97], (y) => [[11, y, 22, 2.4, INK], [11, y + 5, 74, 0.5, TEXT], ...text(y + 9, 74, 70, 46)]),
  ],
  MODERN: [
    [11, 12, 1.8, 16.5, TEAL],
    [17, 12, 44, 5, INK],
    [17, 20, 28, 2.2, TEAL],
    [17, 26, 52, 2, TEXT],
    ...at([37, 67, 97], (y) => [[11, y, 1.4, 4, TEAL], [15, y + 0.8, 22, 2.4, TEAL], ...text(y + 8.5, 74, 70, 46)]),
  ],
};

function TemplateSketch({ template }: { template: ResumeTemplateKey }) {
  return (
    <svg viewBox="0 0 96 124" className="w-full rounded-md bg-white" aria-hidden>
      {SKETCH[template].map(([x, y, width, height, fill], i) => (
        <rect key={i} x={x} y={y} width={width} height={height} rx={Math.min(height, 2) / 2} fill={fill} />
      ))}
    </svg>
  );
}

const OPTIONS = RESUME_TEMPLATES.map((value) => ({ value, label: TEMPLATE_INFO[value].label, icon: <TemplateSketch template={value} /> }));

/** Modelos do currículo lado a lado, cada um com um desenho de como fica. */
export function TemplateTiles({ name, value, onChange }: { name?: string; value: ResumeTemplateKey; onChange: (value: ResumeTemplateKey) => void }) {
  return (
    <div>
      <ChoiceGroup
        variant="tiles"
        name={name}
        label="Modelo"
        options={OPTIONS}
        value={value}
        onChange={(v) => onChange(v as ResumeTemplateKey)}
        className="grid-cols-3"
      />
      <p className="mt-2.5 text-[13px] leading-snug text-fg-subtle">{TEMPLATE_INFO[value].description}</p>
    </div>
  );
}
