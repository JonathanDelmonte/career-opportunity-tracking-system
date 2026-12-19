import type { Metadata } from "next";
import { requireUser } from "@/modules/auth/dal";
import { prisma } from "@/lib/db";
import { PageHeader } from "@/components/ui/layout";
import { CreateProfileForm } from "@/components/profiles/create-profile-form";

export const metadata: Metadata = { title: "Novo perfil" };

export default async function NewProfilePage({ searchParams }: { searchParams: Promise<{ "boas-vindas"?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const hasSelf = (await prisma.profile.count({ where: { userId: user.id, relation: "SELF" } })) > 0;
  return (
    <div className="max-w-[1000px]">
      <PageHeader
        eyebrow={sp["boas-vindas"] ? "Conta criada" : undefined}
        title={sp["boas-vindas"] ? "Agora, crie o seu perfil" : "Novo perfil"}
        description="Leva um minuto. Formação, experiências e o resto você completa depois, no seu ritmo."
      />
      <CreateProfileForm suggestSelf={!hasSelf} userName={user.name} />
    </div>
  );
}
