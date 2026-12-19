import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText, FolderLock } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { ALLOWED_BY_KIND, DOCUMENT_KIND_LABELS, formatBytes, listDocuments } from "@/modules/documents/service";
import { maxUploadBytes, megabytesLabel, storageQuotaBytes } from "@/modules/documents/limits";
import { FILE_KIND_INFO } from "@/modules/documents/sniff";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { DeleteDocumentButton, UploadDocumentForm } from "@/components/documents/document-forms";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";

export const metadata: Metadata = { title: "Documentos" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ perfil?: string }> }) {
  const user = await requireUser();
  const [{ perfil }, profiles, activeId] = await Promise.all([searchParams, listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const filter = profiles.find((p) => p.id === perfil)?.id;
  const docs = await listDocuments(user.id, filter);
  const allDocs = filter ? await listDocuments(user.id) : docs;
  const used = allDocs.reduce((sum, d) => sum + d.sizeBytes, 0);
  const kinds = (Object.keys(DOCUMENT_KIND_LABELS) as (keyof typeof DOCUMENT_KIND_LABELS)[])
    .filter((k) => k !== "RESUME_IMPORT")
    .map((k) => ({ value: k, label: DOCUMENT_KIND_LABELS[k], formats: ALLOWED_BY_KIND[k].map((f) => FILE_KIND_INFO[f].label).join(", ") }));

  return (
    <>
      <PageHeader
        eyebrow="Perfis"
        title="Documentos"
        description="Certificados, declarações e arquivos de apoio de cada perfil. Os arquivos ficam criptografados (AES-256-GCM) e só são lidos quando você baixa."
      />
      {profiles.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<FolderLock />}
            title="Crie um perfil primeiro"
            description="Cada documento pertence a um perfil."
            action={
              <Link href="/perfis/novo" className={buttonClass("primary", "sm")}>
                Criar perfil
              </Link>
            }
          />
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/documentos" className={cn(buttonClass(filter ? "ghost" : "secondary", "sm"))}>
                Todos
              </Link>
              {profiles.map((p) => (
                <Link key={p.id} href={`/documentos?perfil=${p.id}`} className={buttonClass(filter === p.id ? "secondary" : "ghost", "sm")}>
                  {p.label}
                </Link>
              ))}
              <span className="ml-auto text-xs text-fg-subtle num">
                {formatBytes(used)} de {megabytesLabel(storageQuotaBytes())} usados
              </span>
            </div>
            {docs.length === 0 ? (
              <div className="surface">
                <EmptyState
                  icon={<FileText />}
                  title="Nenhum documento"
                  description="Envie certificados, históricos ou o currículo original. Arquivos importados na tela de currículos também aparecem aqui."
                />
              </div>
            ) : (
              <ul className="surface divide-y divide-line">
                {docs.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-5 py-3.5">
                    <ProfileAvatar name={d.profile.personal?.fullName ?? d.profile.label} accent={d.profile.accentColor} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-fg" title={d.name}>
                        {d.name}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={d.kind === "ID_DOCUMENT" ? "warning" : "neutral"}>{DOCUMENT_KIND_LABELS[d.kind]}</Badge>
                        <span className="text-[11px] text-fg-subtle num">
                          {formatBytes(d.sizeBytes)} · {formatDate(d.createdAt)} · {d.profile.label}
                        </span>
                      </div>
                      {d.notes ? <p className="mt-1 text-xs text-fg-subtle">{d.notes}</p> : null}
                    </div>
                    <a href={`/api/v1/documents/${d.id}`} className={buttonClass("ghost", "sm")} download>
                      <Download aria-hidden /> <span className="sr-only sm:not-sr-only">Baixar</span>
                    </a>
                    <DeleteDocumentButton documentId={d.id} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <Panel title="Enviar documento" className="xl:sticky xl:top-6">
              <UploadDocumentForm
                profiles={profiles.map((p) => ({ id: p.id, label: p.label }))}
                defaultProfileId={filter ?? activeId ?? profiles[0]!.id}
                kinds={kinds}
                limit={{ bytes: maxUploadBytes(), label: megabytesLabel(maxUploadBytes()) }}
              />
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
