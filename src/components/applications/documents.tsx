"use client";

import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { FileText, Loader2, Mail, SquarePen } from "lucide-react";
import { setDocumentsAction } from "@/modules/applications/actions";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { Select } from "@/components/ui/field";

export interface DocumentOption {
  id: string;
  /** "Currículo — Empresa X (inglês)" */
  label: string;
  /** Feito para esta vaga. */
  own: boolean;
}

interface Chosen {
  resumeId: string | null;
  letterId: string | null;
}

function Row({ icon, title, hint, children, links }: { icon: ReactNode; title: string; hint?: ReactNode; children: ReactNode; links?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center gap-2 text-[13px] font-medium text-fg [&_svg]:size-4 [&_svg]:text-fg-subtle">
        {icon} {title}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">{children}</div>
        {links ? <div className="flex shrink-0 items-center gap-1">{links}</div> : null}
      </div>
      {hint ? <p className="text-[13px] leading-snug text-fg-subtle">{hint}</p> : null}
    </div>
  );
}

function Options({ list, ownLabel, otherLabel }: { list: DocumentOption[]; ownLabel: string; otherLabel: string }) {
  const [own, other] = [list.filter((o) => o.own), list.filter((o) => !o.own)];
  const items = (l: DocumentOption[]) =>
    l.map((o) => (
      <option key={o.id} value={o.id}>
        {o.label}
      </option>
    ));
  if (!own.length || !other.length) return items(list);
  return (
    <>
      <optgroup label={ownLabel}>{items(own)}</optgroup>
      <optgroup label={otherLabel}>{items(other)}</optgroup>
    </>
  );
}

/** Currículo e carta da candidatura. A escolha é salva na hora. */
export function DocumentsForm({
  applicationId,
  resumes,
  letters,
  resumeId,
  letterId,
  byEmail,
}: {
  applicationId: string;
  resumes: DocumentOption[];
  letters: DocumentOption[];
  byEmail: boolean;
} & Chosen) {
  const [chosen, choose] = useOptimistic<Chosen>({ resumeId, letterId });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (change: Partial<Chosen>) => {
    const next = { ...chosen, ...change };
    setError(null);
    start(async () => {
      choose(next);
      const fd = new FormData();
      fd.set("_applicationId", applicationId);
      if (next.resumeId) fd.set("resumeId", next.resumeId);
      if (next.letterId) fd.set("coverLetterId", next.letterId);
      const result = await setDocumentsAction(undefined, fd);
      if (!result?.ok) setError(result?.message ?? "Não foi possível salvar.");
    });
  };
  const link = buttonClass("ghost", "sm");

  return (
    <div className="divide-y divide-line">
      <Row
        icon={<FileText aria-hidden />}
        title="Currículo"
        links={
          chosen.resumeId ? (
            <>
              <DownloadLink href={`/api/v1/resumes/${chosen.resumeId}/export?format=pdf`} className={link}>
                PDF
              </DownloadLink>
              <Link href={`/curriculos/${chosen.resumeId}`} className={link}>
                <SquarePen aria-hidden /> Abrir
              </Link>
            </>
          ) : null
        }
      >
        {resumes.length ? (
          <Select aria-label="Currículo da candidatura" value={chosen.resumeId ?? ""} disabled={pending} onChange={(e) => save({ resumeId: e.target.value || null })}>
            <option value="">Escolha o currículo…</option>
            <Options list={resumes} ownLabel="Feitos para esta vaga" otherLabel="Outros currículos" />
          </Select>
        ) : (
          <p className="text-[13px] text-fg-muted">
            Este perfil ainda não tem currículo.{" "}
            <Link href="/curriculos" className="text-accent hover:underline">
              Criar currículo
            </Link>
          </p>
        )}
      </Row>
      <Row
        icon={<Mail aria-hidden />}
        title="Carta de apresentação"
        hint={byEmail ? "Na candidatura por e-mail, a carta é o próprio texto da mensagem." : "Opcional. Vai para o formulário quando ele tem lugar para a carta."}
        links={
          chosen.letterId ? (
            <>
              <DownloadLink href={`/api/v1/letters/${chosen.letterId}/export`} className={link}>
                PDF
              </DownloadLink>
              <Link href={`/cartas/${chosen.letterId}`} className={link}>
                <SquarePen aria-hidden /> Abrir
              </Link>
            </>
          ) : null
        }
      >
        <Select aria-label="Carta da candidatura" value={chosen.letterId ?? ""} disabled={pending || !letters.length} onChange={(e) => save({ letterId: e.target.value || null })}>
          <option value="">{letters.length ? "Sem carta" : "Nenhuma carta neste perfil"}</option>
          <Options list={letters} ownLabel="Feitas para esta vaga" otherLabel="Outras cartas" />
        </Select>
      </Row>
      <div role="status" aria-live="polite" className="empty:hidden">
        {pending ? (
          <p className="flex items-center gap-2 pt-3 text-xs text-fg-subtle">
            <Loader2 className="size-3.5 animate-spin" aria-hidden /> Salvando…
          </p>
        ) : error ? (
          <p className="pt-3 text-[13px] text-danger">{error}</p>
        ) : null}
      </div>
    </div>
  );
}
