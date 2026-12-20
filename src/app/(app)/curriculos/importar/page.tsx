import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, FileText } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { maxUploadBytes, megabytesLabel } from "@/modules/documents/limits";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { profileNames } from "@/modules/profiles/naming";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { ImportWizard } from "@/components/resumes/import-wizard";

export const metadata: Metadata = { title: "Importar currículo" };

export default async function ImportResumePage({ searchParams }: { searchParams: Promise<{ perfil?: string }> }) {
  const user = await requireUser();
  const [{ perfil }, profiles, activeId] = await Promise.all([searchParams, listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const chosen = profiles.find((p) => p.id === perfil) ?? profiles.find((p) => p.id === activeId);

  return (
    <>
      <Link href="/curriculos" className="mb-3 inline-flex min-h-8 items-center gap-1 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Currículos
      </Link>
      {chosen ? (
        <ImportWizard
          people={profiles.map((p) => ({ id: p.id, name: profileNames({ label: p.label, fullName: p.personal?.fullName }).name, accent: p.accentColor }))}
          personId={chosen.id}
          limit={{ bytes: maxUploadBytes(), label: megabytesLabel(maxUploadBytes()) }}
        />
      ) : (
        <>
          <PageHeader title="Importar currículo" description="O Farol lê o arquivo e separa as informações. Nada entra no perfil sem você conferir." />
          <div className="surface">
            <EmptyState
              icon={<FileText />}
              title="Primeiro, crie um perfil"
              description="É nele que as informações do currículo vão ficar."
              action={
                <ButtonLink href="/perfis/novo" variant="accent">
                  Criar perfil
                </ButtonLink>
              }
            />
          </div>
        </>
      )}
    </>
  );
}
