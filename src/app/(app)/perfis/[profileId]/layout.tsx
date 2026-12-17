import type { ReactNode } from "react";
import { getProfile } from "@/modules/profiles/loader";
import { RELATION_LABELS } from "@/modules/profiles/labels";
import { countryName } from "@/lib/countries";
import { Badge } from "@/components/ui/badge";
import { ProfileNav } from "@/components/profiles/profile-nav";
import { ProfileAvatar } from "@/components/shell/profile-switcher";

export default async function ProfileLayout({ children, params }: { children: ReactNode; params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const name = p.personal?.fullName ?? p.label;
  const location = [p.personal?.city, p.personal?.state, p.personal?.countryOfResidence ? countryName(p.personal.countryOfResidence) : null]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <header className="mb-5 flex flex-wrap items-center gap-4">
        <ProfileAvatar name={name} accent={p.accentColor} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-fg-subtle">{p.label}</p>
          <h1 className="truncate text-[22px] font-semibold tracking-tight text-fg">{name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge>{RELATION_LABELS[p.relation]}</Badge>
            {p.age !== null ? (
              <Badge tone={p.isMinor ? "warning" : "neutral"}>
                {p.age} anos{p.isMinor ? " · menor de idade" : ""}
              </Badge>
            ) : (
              <Badge tone="warning">Data de nascimento não informada</Badge>
            )}
            {location ? <Badge>{location}</Badge> : null}
          </div>
        </div>
      </header>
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
      {children}
    </>
  );
}
