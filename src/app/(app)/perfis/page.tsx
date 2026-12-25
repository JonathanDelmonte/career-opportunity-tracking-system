import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChevronRight, Plus, UsersRound } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { listProfiles } from "@/modules/profiles/access";
import { profileCompleteness } from "@/modules/profiles/completeness";
import { RELATION_LABELS } from "@/modules/profiles/labels";
import { profileNames } from "@/modules/profiles/naming";
import { PageHeader, EmptyState, Notice } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { Meter } from "@/components/ui/meter";
import { OriginLine } from "@/components/profiles/origin-line";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";

export const metadata: Metadata = { title: "Perfis" };

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<{ excluido?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const list = await listProfiles(user.id);
  const profiles = await Promise.all(list.map((p) => loadProfileAggregate(user.id, p.id)));

  return (
    <>
      <PageHeader
        title="Perfis"
        description="Um perfil por pessoa: o seu e os de quem você ajuda. Dados e currículos nunca se misturam."
        actions={
          profiles.length ? (
            <ButtonLink href="/perfis/novo" variant="accent">
              <Plus aria-hidden /> Novo perfil
            </ButtonLink>
          ) : null
        }
      />
      {sp.excluido ? (
        <Notice tone="success" className="mb-6">
          Perfil excluído definitivamente.
        </Notice>
      ) : null}
      {profiles.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<UsersRound />}
            title="Nenhum perfil ainda"
            description="Comece pelo nome. Formação, experiências e o resto você completa aos poucos."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                <Plus aria-hidden /> Criar perfil
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {profiles.map((p) => {
            const { score } = profileCompleteness(p);
            const { name, nickname } = profileNames({ label: p.label, fullName: p.personal?.fullName });
            const about = [
              nickname,
              p.relation === "SELF" ? null : RELATION_LABELS[p.relation],
              p.age === null ? null : `${p.age} anos${p.isMinor ? " (menor de idade)" : ""}`,
            ].filter(Boolean);
            return (
              <li key={p.id} className="min-w-0">
                <Link href={`/perfis/${p.id}`} className="group surface flex h-full flex-col gap-5 p-5 transition-colors hover:border-white/[0.16] hover:bg-ink-850 sm:p-6">
                  <div className="flex items-center gap-4">
                    <ProfileAvatar name={name} accent={p.accentColor} size="lg" className="size-14 rounded-xl text-lg" />
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-base font-semibold leading-snug tracking-tight text-fg">{name}</h2>
                      {about.length ? <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{about.join(" · ")}</p> : null}
                      <OriginLine profile={p} className="mt-2 text-[13px] leading-snug text-fg-subtle" />
                    </div>
                    <ChevronRight className="size-5 shrink-0 text-fg-subtle transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-fg" aria-hidden />
                  </div>
                  <div className="mt-auto">
                    <div className="mb-2 flex items-center justify-between text-[13px]">
                      <span className="text-fg-subtle">Perfil preenchido</span>
                      <span className="num font-medium text-fg">{score}%</span>
                    </div>
                    <Meter value={score} label={`Perfil de ${name} preenchido`} tone={score === 100 ? "success" : "accent"} />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
