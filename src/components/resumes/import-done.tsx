"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/ui/link";
import { Check, FileText } from "lucide-react";
import { pluralize } from "@/lib/utils";
import type { ImportReviewData } from "@/modules/resumes/import/actions";
import type { ImportKind } from "@/modules/resumes/import/items";
import { Button, ButtonLink } from "@/components/ui/button";
import { SECTIONS, sectionHref } from "@/components/profiles/sections";

/** Quantos itens de cada tipo entraram no perfil. */
export type Added = Partial<Record<ImportKind | "personal", number>>;

const KINDS: { kind: ImportKind | "personal"; slug: string; one: string; many: string }[] = [
  { kind: "personal", slug: "dados", one: "dado pessoal", many: "dados pessoais" },
  { kind: "experience", slug: "experiencias", one: "experiência", many: "experiências" },
  { kind: "education", slug: "formacao", one: "formação", many: "formações" },
  { kind: "project", slug: "projetos", one: "projeto", many: "projetos" },
  { kind: "certification", slug: "certificacoes", one: "certificado", many: "certificados" },
  { kind: "skill", slug: "competencias", one: "competência", many: "competências" },
  { kind: "language", slug: "idiomas", one: "idioma", many: "idiomas" },
];

/** Último passo: o que entrou, com o caminho para ver no perfil e no currículo. */
export function ImportDone({ data, added, left, onBack, onRestart }: { data: ImportReviewData; added: Added; left: number; onBack: () => void; onRestart: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, []);
  const total = Object.values(added).reduce((sum, n) => sum + n, 0);

  return (
    <div className="surface animate-rise px-5 py-9 sm:px-10 sm:py-12">
      <div className="mx-auto flex max-w-[560px] flex-col items-center text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-success/[0.12] text-success" aria-hidden>
          <Check className="size-8" strokeWidth={2.5} />
        </span>
        <h2 ref={heading} tabIndex={-1} className="mt-5 text-2xl font-semibold tracking-tight text-fg outline-none">
          Tudo no perfil
        </h2>
        <p className="mt-1.5 text-[15px] leading-relaxed text-fg-muted">
          {pluralize(total, "informação foi", "informações foram")} para o perfil de {data.profileName}.
        </p>
        <ul className="mt-6 flex flex-wrap justify-center gap-2">
          {KINDS.filter((k) => added[k.kind]).map((k) => {
            const Icon = SECTIONS.find((s) => s.slug === k.slug)!.icon;
            return (
              <li key={k.kind}>
                <Link
                  href={sectionHref(data.profileId, k.slug)}
                  className="num inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-ink-850 px-3 text-sm text-fg transition-colors hover:border-white/25 hover:bg-ink-750"
                >
                  <Icon className="size-4 text-fg-subtle" aria-hidden />
                  {pluralize(added[k.kind]!, k.one, k.many)}
                </Link>
              </li>
            );
          })}
        </ul>
        <div className="mt-8 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
          {data.resumeId ? (
            <ButtonLink href={`/curriculos/${data.resumeId}`} variant="accent" size="lg">
              <FileText aria-hidden /> Ver o currículo
            </ButtonLink>
          ) : null}
          <ButtonLink href={`/perfis/${data.profileId}`} size="lg">
            Ver o perfil
          </ButtonLink>
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-x-2 gap-y-1">
          {left ? (
            <Button variant="ghost" onClick={onBack}>
              Rever {left === 1 ? "o que ficou" : `os ${left} que ficaram`} de fora
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onRestart}>
            Importar outro arquivo
          </Button>
        </div>
      </div>
    </div>
  );
}
