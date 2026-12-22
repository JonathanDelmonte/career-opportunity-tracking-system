import type { Metadata } from "next";
import { FolderLock } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { profileNames } from "@/modules/profiles/naming";
import { listDocuments } from "@/modules/documents/service";
import { accountStorageUsed } from "@/modules/documents/usage";
import { maxUploadBytes, megabytesLabel, storageQuotaBytes } from "@/modules/documents/limits";
import { formatDay } from "@/lib/dates";
import { formatBytes } from "@/lib/utils";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { DocumentsView } from "@/components/documents/documents-view";

export const metadata: Metadata = { title: "Documentos" };

export default async function DocumentsPage() {
  const user = await requireUser();
  const [profiles, activeId, docs] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), listDocuments(user.id)]);

  if (profiles.length === 0)
    return (
      <>
        <PageHeader title="Documentos" description="Certificados, histórico escolar e outros arquivos, sempre à mão para uma candidatura." />
        <div className="surface">
          <EmptyState
            icon={<FolderLock />}
            title="Primeiro, crie um perfil"
            description="Cada documento pertence a uma pessoa."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  // Conta também os arquivos guardados das candidaturas (currículos enviados e prints).
  const used = await accountStorageUsed(user.id);
  const quota = storageQuotaBytes();
  return (
    <DocumentsView
      people={profiles
        .toSorted((a, b) => Number(b.id === activeId) - Number(a.id === activeId))
        .map((p) => ({
          id: p.id,
          name: profileNames({ label: p.label, fullName: p.personal?.fullName }).name,
          accent: p.accentColor,
          docs: docs
            .filter((d) => d.profileId === p.id)
            .map((d) => ({ id: d.id, name: d.name, kind: d.kind, notes: d.notes, size: formatBytes(d.sizeBytes), when: formatDay(d.createdAt) })),
        }))}
      limit={{ bytes: maxUploadBytes(), label: megabytesLabel(maxUploadBytes()) }}
      storage={{ percent: (used / quota) * 100, text: `${formatBytes(used)} de ${megabytesLabel(quota)}` }}
    />
  );
}
