import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { prisma } from "@/lib/db";
import { PageHeader, Panel, Notice } from "@/components/ui/layout";
import { CreateProfileForm } from "@/components/profiles/create-profile-form";

export const metadata: Metadata = { title: "Novo perfil" };

export default async function NewProfilePage({ searchParams }: { searchParams: Promise<{ "boas-vindas"?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const hasSelf = (await prisma.profile.count({ where: { userId: user.id, relation: "SELF" } })) > 0;
  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow="Perfis"
        title="Novo perfil"
        description="Cada perfil é independente: dados, currículos, documentos e, nas próximas fases, operações e candidaturas nunca se misturam."
      />
      {sp["boas-vindas"] ? (
        <Notice tone="accent" icon={<Sparkles />} title="Conta criada" className="mb-6">
          Comece criando o seu perfil. Depois você pode adicionar outros — por exemplo, o perfil do seu irmão.
        </Notice>
      ) : null}
      <Panel>
        <CreateProfileForm suggestSelf={!hasSelf} />
      </Panel>
    </div>
  );
}
