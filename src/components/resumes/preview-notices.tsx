"use client";

import Link from "@/components/ui/link";
import { AtSign, ChevronDown, Languages } from "lucide-react";
import type { ResumeModel } from "@/modules/resumes/model";
import { resumeLanguageName } from "@/modules/resumes/naming";
import { pluralize } from "@/lib/utils";

const box = "rounded-xl border border-warning/25 bg-warning/[0.06] text-[13px] leading-snug text-fg-muted";
const action = "font-medium text-fg underline-offset-2 hover:underline";

/** O que vale conferir antes de enviar, em uma linha cada. Os detalhes ficam recolhidos. */
export function PreviewNotices({
  model,
  profileId,
  profileLanguage,
  contactInProfile,
  onShowContact,
}: {
  model: ResumeModel;
  profileId: string;
  profileLanguage: string;
  /** O perfil tem e-mail ou telefone (se não aparecem, foram escondidos aqui). */
  contactInProfile: boolean;
  onShowContact: () => void;
}) {
  const unreachable = model.blocks.length > 0 && !model.contacts.some((c) => c.field === "email" || c.field === "phone");
  const { untranslated } = model;
  if (!unreachable && !untranslated.length) return null;
  return (
    <div className="mb-3 flex flex-col gap-2">
      {unreachable ? (
        <p className={`${box} flex items-center gap-2.5 px-3.5 py-2.5`}>
          <AtSign className="size-4 shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 flex-1">Sem e-mail nem telefone: ninguém consegue responder.</span>
          {contactInProfile ? (
            <button type="button" onClick={onShowContact} className={action}>
              Mostrar
            </button>
          ) : (
            <Link href={`/perfis/${profileId}/dados`} className={action}>
              Completar
            </Link>
          )}
        </p>
      ) : null}
      {untranslated.length ? (
        <details className={`${box} group`}>
          <summary className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-2.5 hover:bg-white/[0.02]">
            <Languages className="size-4 shrink-0 text-warning" aria-hidden />
            <span className="min-w-0 flex-1">
              {pluralize(untranslated.length, "texto ainda sai", "textos ainda saem")} em {resumeLanguageName(profileLanguage)}
            </span>
            <span className="shrink-0 font-medium text-fg">Ver quais</span>
            <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t border-warning/15 px-3.5 py-3">
            <ul className="scrollbar-thin flex max-h-40 list-disc flex-col gap-1 overflow-y-auto pl-5">
              {untranslated.map((label) => (
                <li key={label} className="break-words">
                  {label}
                </li>
              ))}
            </ul>
            <p className="mt-3">
              A tradução fica no próprio item do perfil.{" "}
              <Link href={`/perfis/${profileId}`} className={action}>
                Traduzir no perfil
              </Link>
            </p>
          </div>
        </details>
      ) : null}
    </div>
  );
}
