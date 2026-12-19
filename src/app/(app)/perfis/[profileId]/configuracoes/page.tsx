import type { Metadata } from "next";
import { Settings2, Trash2 } from "lucide-react";
import { getProfile } from "@/modules/profiles/loader";
import { Disclosure } from "@/components/ui/disclosure";
import { DeleteProfileForm, ProfileSettingsForm } from "@/components/profiles/profile-forms";
import { SectionHeader } from "@/components/profiles/section-header";

export const metadata: Metadata = { title: "Configurações do perfil" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  return (
    <>
      <SectionHeader icon={<Settings2 />} title="Configurações" description="Como o perfil aparece e em que idioma ele é escrito." />
      <ProfileSettingsForm
        profileId={p.id}
        name={p.personal?.fullName ?? p.label}
        values={{ label: p.label, relation: p.relation, accentColor: p.accentColor, primaryLanguage: p.primaryLanguage }}
      />
      <Disclosure icon={<Trash2 />} title="Excluir este perfil" summary="Apaga os dados, os currículos e os documentos dele" className="mt-8">
        <DeleteProfileForm profileId={p.id} label={p.label} />
      </Disclosure>
    </>
  );
}
