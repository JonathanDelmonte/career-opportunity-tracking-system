import type { Metadata } from "next";
import { MessageSquareText } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";
import { getProfile } from "@/modules/profiles/loader";
import { Notice } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Instruções permanentes" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const prefill = [
    { label: "Empresas de tecnologia", values: { title: "Preferência por empresas de tecnologia", scope: "ALL", isActive: true, content: "Priorizar empresas de tecnologia e destacar meu interesse por produtos digitais." } },
    { label: "Aprendizado", values: { title: "Interesse em aprendizado e desenvolvimento", scope: "COVER_LETTER", isActive: true, content: "Enfatizar interesse em aprender, receber mentoria e me desenvolver profissionalmente." } },
    { label: "Remoto", values: { title: "Disponibilidade para trabalho remoto", scope: "ALL", isActive: true, content: "Tenho disponibilidade para trabalho remoto." } },
    { label: "Internacional", values: { title: "Interesse em oportunidades internacionais", scope: "SEARCH", isActive: true, content: "Considerar oportunidades internacionais compatíveis com meus direitos de trabalho e idiomas reais." } },
  ];
  if (p.isMinor) {
    prefill.unshift({
      label: "Estudante menor de idade",
      values: {
        title: "Apresentação como estudante",
        scope: "COVER_LETTER",
        isActive: true,
        content: `Sou estudante do ensino médio, tenho ${p.age} anos e estou buscando oportunidades que me permitam desenvolver habilidades profissionais, adquirir experiência prática e conhecer melhor o mercado de trabalho. Tenho interesse em aprender, colaborar com equipes e participar de projetos que contribuam para meu desenvolvimento.`,
      },
    });
  }
  return (
    <CollectionSection
      profileId={profileId}
      kind="instruction"
      icon={<MessageSquareText />}
      prefill={prefill}
      intro={
        <Notice tone="neutral" className="mb-5">
          Na fase 3, a IA adaptará estas orientações a cada oportunidade — sem inventar experiências, certificados ou competências e sem
          incluir dados pessoais desnecessários. A idade no modelo acima é calculada pela data de nascimento.
        </Notice>
      }
    />
  );
}
