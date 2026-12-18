import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, FileText } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { ImportWizard } from "@/components/resumes/import-wizard";
import { maxUploadBytes, megabytesLabel } from "@/modules/documents/limits";

export const metadata: Metadata = { title: "Importar currículo" };

export default async function ImportResumePage({ searchParams }: { searchParams: Promise<{ perfil?: string }> }) {
  const user = await requireUser();
  const [{ perfil }, profiles, activeId] = await Promise.all([
    searchParams,
    listProfiles(user.id),
    resolveActiveProfileId(user.id, user.activeProfileId),
  ]);
  const defaultId = profiles.find((p) => p.id === perfil)?.id ?? activeId ?? profiles[0]?.id ?? "";

  return (
    <>
      <Link href="/curriculos" className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Currículos
      </Link>
      <PageHeader
        eyebrow="Currículos"
        title="Importar currículo"
        description="Lê um currículo existente e sugere itens para o perfil. Você revisa tudo antes de gravar — nada é aplicado automaticamente e nada é inventado."
      />
      {profiles.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<FileText />}
            title="Crie um perfil primeiro"
            description="Os dados importados são gravados em um perfil."
            action={
              <ButtonLink href="/perfis/novo" variant="primary" size="sm">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <Notice tone="neutral">
            A leitura desta fase usa regras (títulos de seção, datas e marcadores) em português, inglês, espanhol, italiano, francês e alemão.
            Layouts em várias colunas ou com tabelas podem sair fora de ordem, e PDFs digitalizados (imagem) não são lidos porque não há OCR.
            A extração assistida por IA entra na fase 3, apenas com um provedor que você configurar.
          </Notice>
          <ImportWizard
            profiles={profiles.map((p) => ({ id: p.id, label: p.label }))}
            defaultProfileId={defaultId}
            limit={{ bytes: maxUploadBytes(), label: megabytesLabel(maxUploadBytes()) }}
          />
        </div>
      )}
    </>
  );
}
