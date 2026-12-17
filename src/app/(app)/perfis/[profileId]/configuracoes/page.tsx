import type { Metadata } from "next";
import { getProfile } from "@/modules/profiles/loader";
import { Panel } from "@/components/ui/layout";
import { DeleteProfileForm, ProfileSettingsForm } from "@/components/profiles/profile-forms";

export const metadata: Metadata = { title: "Configurações do perfil" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Panel title="Perfil">
        <ProfileSettingsForm
          profileId={p.id}
          values={{ label: p.label, relation: p.relation, accentColor: p.accentColor, primaryLanguage: p.primaryLanguage }}
        />
      </Panel>
      <Panel
        title="Excluir perfil"
        description="Remove definitivamente dados pessoais, formação, experiências, competências, currículos (com versões) e documentos criptografados deste perfil. Não pode ser desfeito."
        className="border-danger/20"
      >
        <DeleteProfileForm profileId={p.id} label={p.label} />
      </Panel>
    </div>
  );
}
