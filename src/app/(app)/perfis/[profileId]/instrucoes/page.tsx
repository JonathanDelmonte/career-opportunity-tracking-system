import type { Metadata } from "next";
import { CollectionSection } from "@/components/profiles/collection-section";
import type { Template } from "@/components/profiles/entity-manager";
import { getProfile } from "@/modules/profiles/loader";

export const metadata: Metadata = { title: "Instruções para a IA" };

const TEMPLATES: Template[] = [
  {
    label: "Priorizar empresas de tecnologia",
    values: {
      title: "Preferência por empresas de tecnologia",
      scope: "ALL",
      isActive: true,
      content: "Priorizar empresas de tecnologia e destacar meu interesse por produtos digitais.",
    },
  },
  {
    label: "Destacar a vontade de aprender",
    values: {
      title: "Interesse em aprendizado e desenvolvimento",
      scope: "COVER_LETTER",
      isActive: true,
      content: "Enfatizar interesse em aprender, receber mentoria e me desenvolver profissionalmente.",
    },
  },
  {
    label: "Trabalho remoto",
    values: { title: "Disponibilidade para trabalho remoto", scope: "ALL", isActive: true, content: "Tenho disponibilidade para trabalho remoto." },
  },
  {
    label: "Vagas no exterior",
    values: {
      title: "Interesse em oportunidades internacionais",
      scope: "SEARCH",
      isActive: true,
      content: "Considerar oportunidades internacionais compatíveis com meus direitos de trabalho e idiomas reais.",
    },
  },
];

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const student: Template = {
    label: "Estudante menor de idade",
    values: {
      title: "Apresentação como estudante",
      scope: "COVER_LETTER",
      isActive: true,
      content: `Sou estudante do ensino médio, tenho ${p.age} anos e estou buscando oportunidades que me permitam desenvolver habilidades profissionais, adquirir experiência prática e conhecer melhor o mercado de trabalho. Tenho interesse em aprender, colaborar com equipes e participar de projetos que contribuam para meu desenvolvimento.`,
    },
  };
  return (
    <>
      <CollectionSection profileId={profileId} kind="instruction" templates={p.isMinor ? [student, ...TEMPLATES] : TEMPLATES} />
      <p className="mt-6 max-w-2xl text-[13px] leading-relaxed text-fg-subtle">
        A escrita por IA ainda não está ligada: por enquanto as instruções ficam guardadas. Quando ela chegar, vai segui-las sem inventar experiências,
        certificados ou competências.
      </p>
    </>
  );
}
