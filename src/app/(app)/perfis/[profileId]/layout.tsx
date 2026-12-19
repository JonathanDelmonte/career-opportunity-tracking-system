import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import { prisma } from "@/lib/db";
import { getProfile } from "@/modules/profiles/loader";
import { RELATION_LABELS } from "@/modules/profiles/labels";
import { profileNames } from "@/modules/profiles/naming";
import { ButtonLink } from "@/components/ui/button";
import { OriginLine } from "@/components/profiles/origin-line";
import { NextSection, ProfileNav } from "@/components/profiles/profile-nav";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";

export default async function ProfileLayout({ children, params }: { children: ReactNode; params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const master = await prisma.resume.findFirst({ where: { profileId: p.id, kind: "MASTER" }, select: { id: true } });
  const { name, nickname } = profileNames({ label: p.label, fullName: p.personal?.fullName });
  const about = [
    nickname,
    p.relation === "SELF" ? null : RELATION_LABELS[p.relation],
    p.age === null ? null : `${p.age} anos${p.isMinor ? " (menor de idade)" : ""}`,
  ].filter(Boolean);

  return (
    <>
      <header className="mb-6 flex items-center gap-4 lg:mb-9">
        <ProfileAvatar name={name} accent={p.accentColor} size="lg" className="max-sm:size-13 max-sm:rounded-xl max-sm:text-base" />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-xl font-semibold leading-tight tracking-tight text-fg sm:text-2xl">{name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm leading-snug text-fg-muted">
            {about.length ? <p>{about.join(" · ")}</p> : null}
            <OriginLine profile={p} />
          </div>
        </div>
        {master ? (
          <ButtonLink href={`/curriculos/${master.id}`} aria-label="Ver currículo" className="max-sm:size-10 max-sm:px-0">
            <FileText aria-hidden /> <span className="max-sm:hidden">Ver currículo</span>
          </ButtonLink>
        ) : null}
      </header>
      <div className="lg:grid lg:grid-cols-[188px_minmax(0,1fr)] lg:gap-8 xl:grid-cols-[208px_minmax(0,1fr)] xl:gap-12">
        <ProfileNav
          profileId={p.id}
          counts={{
            formacao: p.educations.length,
            experiencias: p.experiences.length,
            projetos: p.projects.length,
            competencias: p.skills.length,
            idiomas: p.languages.length,
            certificacoes: p.certifications.length,
            nacionalidades: p.nationalities.length,
            instrucoes: p.instructions.length,
          }}
        />
        <div className="min-w-0">
          {children}
          <NextSection profileId={p.id} />
        </div>
      </div>
    </>
  );
}
