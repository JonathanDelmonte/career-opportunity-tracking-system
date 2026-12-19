import {
  Award,
  Briefcase,
  Flag,
  FolderGit2,
  GraduationCap,
  IdCard,
  KeyRound,
  Languages,
  LayoutDashboard,
  MessageSquareText,
  Settings2,
  SlidersHorizontal,
  Target,
  type LucideIcon,
} from "lucide-react";
import type { CollectionKind } from "@/modules/profiles/fields";

/** Ícone de cada coleção: o mesmo no menu, nos títulos e nos cartões. */
export const KIND_ICON: Record<CollectionKind, LucideIcon> = {
  education: GraduationCap,
  experience: Briefcase,
  project: FolderGit2,
  certification: Award,
  skill: Target,
  language: Languages,
  nationality: Flag,
  workAuthorization: KeyRound,
  instruction: MessageSquareText,
};

export interface ProfileSection {
  /** Parte final do endereço; vazio é a visão geral. */
  slug: string;
  label: string;
  icon: LucideIcon;
}

export const SECTION_GROUPS: { title: string | null; items: ProfileSection[] }[] = [
  { title: null, items: [{ slug: "", label: "Visão geral", icon: LayoutDashboard }] },
  {
    title: "Identidade",
    items: [
      { slug: "dados", label: "Dados pessoais", icon: IdCard },
      { slug: "nacionalidades", label: "Nacionalidades", icon: KIND_ICON.nationality },
    ],
  },
  {
    title: "Trajetória",
    items: [
      { slug: "formacao", label: "Formação", icon: KIND_ICON.education },
      { slug: "experiencias", label: "Experiências", icon: KIND_ICON.experience },
      { slug: "projetos", label: "Projetos", icon: KIND_ICON.project },
      { slug: "certificacoes", label: "Certificações", icon: KIND_ICON.certification },
    ],
  },
  {
    title: "Habilidades",
    items: [
      { slug: "competencias", label: "Competências", icon: KIND_ICON.skill },
      { slug: "idiomas", label: "Idiomas", icon: KIND_ICON.language },
    ],
  },
  {
    title: "Objetivos",
    items: [
      { slug: "preferencias", label: "Preferências", icon: SlidersHorizontal },
      { slug: "instrucoes", label: "Instruções para a IA", icon: KIND_ICON.instruction },
    ],
  },
  { title: null, items: [{ slug: "configuracoes", label: "Configurações", icon: Settings2 }] },
];

export const SECTIONS = SECTION_GROUPS.flatMap((g) => g.items);

export const sectionHref = (profileId: string, slug: string) => (slug ? `/perfis/${profileId}/${slug}` : `/perfis/${profileId}`);
