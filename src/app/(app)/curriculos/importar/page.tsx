import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChevronLeft, FileText } from "lucide-react";
import { aiAccess } from "@/modules/ai/consent";
import { aiConsentViews } from "@/modules/ai/views";
import { requireUser } from "@/modules/auth/dal";
import { maxUploadBytes, megabytesLabel } from "@/modules/documents/limits";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { profileNames } from "@/modules/profiles/naming";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import type { AiReading } from "@/components/resumes/import-ai";
import { ImportWizard } from "@/components/resumes/import-wizard";

export const metadata: Metadata = { title: "Importar currículo" };
/** A leitura com IA espera a resposta do modelo dentro da própria ação. */
export const maxDuration = 300;

/** O que falta, em cada perfil, para a IA poder ler. */
async function aiReadings(userId: string, profileIds: string[]): Promise<Record<string, AiReading>> {
  const consents = await aiConsentViews(userId);
  const readings = await Promise.all(
    profileIds.map(async (id): Promise<[string, AiReading]> => {
      const access = await aiAccess(userId, id);
      if (access.ok) return [id, { status: "ready" }];
      const consent = consents.find((c) => c.profileId === id);
      if (access.reason === "no_consent" && consent) return [id, { status: "no_consent", consent }];
      return [id, { status: access.reason === "minor_without_guardian" ? "no_guardian" : "no_provider" }];
    }),
  );
  return Object.fromEntries(readings);
}

export default async function ImportResumePage({ searchParams }: { searchParams: Promise<{ perfil?: string }> }) {
  const user = await requireUser();
  const [{ perfil }, profiles, activeId] = await Promise.all([searchParams, listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const chosen = profiles.find((p) => p.id === perfil) ?? profiles.find((p) => p.id === activeId);
  const ai = await aiReadings(
    user.id,
    profiles.map((p) => p.id),
  );

  return (
    <>
      <Link href="/curriculos" className="mb-3 inline-flex min-h-8 items-center gap-1 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Currículos
      </Link>
      {chosen ? (
        <ImportWizard
          people={profiles.map((p) => ({ id: p.id, name: profileNames({ label: p.label, fullName: p.personal?.fullName }).name, accent: p.accentColor }))}
          personId={chosen.id}
          ai={ai}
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
