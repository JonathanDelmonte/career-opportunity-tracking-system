"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { Check, FileType2, Loader2, RectangleVertical, ScanText, ShieldCheck } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { cn } from "@/lib/utils";
import { parseResumeImportAction, type ImportReviewData } from "@/modules/resumes/import/actions";
import { buttonClass } from "@/components/ui/button";
import { ChoiceGroup, Switch } from "@/components/ui/choice";
import { DropOverlay } from "@/components/ui/drop-overlay";
import { Field } from "@/components/ui/field";
import { FileDrop, pickFile, type UploadLimit } from "@/components/ui/file-drop";
import { PageHeader } from "@/components/ui/layout";
import { useFileDrag } from "@/components/ui/use-file-drag";
import { personChoice, type Person } from "@/components/profiles/profile-avatar";
import { AiReadingOption, type AiReading } from "./import-ai";
import { ImportDone, type Added } from "./import-done";
import { ImportReview } from "./import-review";

const ACCEPT = ".pdf,.docx";
const STEPS = ["Enviar", "Conferir", "Pronto"];

function Steps({ current }: { current: number }) {
  return (
    <ol aria-label="Etapas" className="mb-7 flex max-w-[480px] items-center gap-3">
      {STEPS.map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-3", i > 0 && "flex-1")}>
          {i > 0 ? <span aria-hidden className={cn("h-px flex-1 transition-colors", i <= current ? "bg-accent/50" : "bg-line-strong")} /> : null}
          <span className="flex items-center gap-2.5">
            <span
              aria-hidden
              className={cn(
                "num flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold transition-colors",
                i < current ? "bg-accent/15 text-accent" : i === current ? "bg-accent text-ink-950" : "border border-line-strong text-fg-subtle",
              )}
            >
              {i < current || current === STEPS.length - 1 ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn("text-sm", i === current ? "font-medium text-fg" : "text-fg-subtle")}>{label}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Tip({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 text-fg-subtle [&_svg]:size-[18px]" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">{title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-fg-subtle">{children}</p>
      </div>
    </li>
  );
}

/** Importação em três passos: enviar o arquivo, conferir o que foi lido e ver o resultado. */
export function ImportWizard({
  people,
  personId,
  ai,
  limit,
}: {
  people: Person[];
  personId: string;
  /** Se a IA pode ler, em cada perfil. */
  ai: Record<string, AiReading>;
  limit: UploadLimit;
}) {
  const uid = useId();
  const [file, setFile] = useState<File | null>(null);
  const [person, setPerson] = useState(personId);
  const [keep, setKeep] = useState(true);
  const [wantsAi, setWantsAi] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reading, startReading] = useTransition();
  const [review, setReview] = useState<ImportReviewData | null>(null);
  /** Muda a cada leitura: uma releitura começa com a revisão zerada. */
  const [readings, setReadings] = useState(0);
  const [done, setDone] = useState<{ added: Added; left: number } | null>(null);

  const aiReading = ai[person] ?? { status: "no_provider" };
  const useAi = wantsAi && aiReading.status === "ready";

  const choose = (next: File | null, problem: string | null = null) => {
    setFile(next);
    setError(problem);
  };
  const dragging = useFileDrag(async (files) => {
    // Com a revisão aberta, soltar um arquivo por engano não pode apagar o que já foi conferido.
    if (review || reading) return;
    const picked = await pickFile(files, ACCEPT, limit);
    if (picked) choose(picked.file, picked.problem);
  });
  const read = () =>
    startReading(async () => {
      const fd = new FormData();
      fd.set("profileId", person);
      if (keep) fd.set("keepOriginal", "on");
      if (useAi) fd.set("useAi", "on");
      fd.set("file", file!);
      const state = await callAction(() => parseResumeImportAction(undefined, fd));
      if (state.ok && state.data) {
        setReview(state.data);
        setReadings((n) => n + 1);
      } else setError(state.message ?? null);
    });
  const restart = () => {
    setReview(null);
    setDone(null);
    choose(null);
  };

  return (
    <>
      <PageHeader title="Importar currículo" description={review ? undefined : "O Farol lê o arquivo e separa as informações. Nada entra no perfil sem você conferir."} />
      <Steps current={done ? 2 : review ? 1 : 0} />

      {review ? (
        <>
          {/* Continua montada no último passo: dá para voltar e rever o que ficou de fora. */}
          <div hidden={Boolean(done)}>
            <ImportReview
              key={readings}
              data={review}
              active={!done}
              rereading={reading}
              rereadError={error}
              onReread={read}
              onDone={(added, left) => setDone({ added, left })}
              onRestart={restart}
            />
          </div>
          {done ? <ImportDone data={review} {...done} onBack={() => setDone(null)} onRestart={restart} /> : null}
        </>
      ) : (
        <div className="grid grid-cols-1 max-w-[1000px] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_270px]">
          <div className="surface flex flex-col gap-6 p-5 sm:p-6">
            <FileDrop
              id={`${uid}-file`}
              title="Arraste o currículo para cá"
              touchTitle="Toque para escolher o currículo"
              hint={`PDF ou Word (.docx), até ${limit.label}`}
              accept={ACCEPT}
              limit={limit}
              file={file}
              onFile={choose}
              error={error}
            />
            {people.length > 1 ? (
              <Field label="De quem é este currículo?" htmlFor={`${uid}-person`} group>
                <ChoiceGroup id={`${uid}-person`} label="De quem é este currículo?" options={people.map(personChoice)} value={person} onChange={setPerson} />
              </Field>
            ) : null}
            <AiReadingOption ai={aiReading} profileId={person} checked={wantsAi} onChange={setWantsAi} />
            <Switch label="Guardar o arquivo em Documentos" help="Fica criptografado, e dá para excluir quando quiser." checked={keep} onChange={setKeep} />
            <button type="button" disabled={!file || reading} onClick={read} className={buttonClass("accent", "lg", "w-full")}>
              {reading ? <Loader2 className="animate-spin" aria-hidden /> : <ScanText aria-hidden />}
              {reading ? (useAi ? "A IA está lendo o currículo…" : "Lendo o currículo…") : "Ler currículo"}
            </button>
            <p role="status" className="-mt-3 text-center text-[13px] text-fg-subtle empty:hidden">
              {reading && useAi ? "Pode levar até um minuto. Fique nesta página." : null}
            </p>
          </div>
          <aside aria-labelledby={`${uid}-tips`}>
            <h2 id={`${uid}-tips`} className="mb-4 text-sm font-medium text-fg-muted">
              Para a leitura sair boa
            </h2>
            <ul className="flex flex-col gap-4">
              <Tip icon={<FileType2 />} title="PDF do editor ou Word">
                Foto e página escaneada o Farol ainda não lê.
              </Tip>
              <Tip icon={<RectangleVertical />} title="Uma coluna só">
                Com colunas lado a lado ou tabelas, o texto pode sair fora de ordem.
              </Tip>
              {useAi ? (
                <Tip icon={<ShieldCheck />} title="Sem os seus dados pessoais">
                  A IA recebe só o texto, sem nome, contato, endereço, documentos nem links.
                </Tip>
              ) : (
                <Tip icon={<ShieldCheck />} title="Só entre você e o Farol">
                  O arquivo não passa por nenhum outro serviço.
                </Tip>
              )}
            </ul>
          </aside>
          {dragging && !reading ? <DropOverlay text="Solte o currículo" /> : null}
        </div>
      )}
    </>
  );
}
