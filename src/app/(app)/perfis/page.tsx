import type { Metadata } from "next";
import Link from "next/link";
import { Plus, UsersRound, ArrowUpRight } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { listProfiles } from "@/modules/profiles/access";
import { profileCompleteness } from "@/modules/profiles/completeness";
import { RELATION_LABELS } from "@/modules/profiles/labels";
import { countryName } from "@/lib/countries";
import { PageHeader, EmptyState, Notice } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Meter } from "@/components/ui/meter";
import { ProfileAvatar } from "@/components/shell/profile-switcher";

export const metadata: Metadata = { title: "Perfis" };

export default async function ProfilesPage({ searchParams }: { searchParams: Promise<{ excluido?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const list = await listProfiles(user.id);
  const profiles = await Promise.all(list.map((p) => loadProfileAggregate(user.id, p.id)));

  return (
    <>
      <PageHeader
        eyebrow="Perfis"
        title="Perfis"
        description="Perfis independentes para você e sua família. A idade é calculada automaticamente e define as regras de elegibilidade."
        actions={
          <ButtonLink href="/perfis/novo" variant="primary" size="sm">
            <Plus aria-hidden /> Novo perfil
          </ButtonLink>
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
            description="Crie seu perfil para cadastrar formação, experiências e competências e gerar currículos."
            action={
              <ButtonLink href="/perfis/novo" variant="primary" size="sm">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {profiles.map((p) => {
            const c = profileCompleteness(p);
            const location = [p.personal?.city, p.personal?.countryOfResidence ? countryName(p.personal.countryOfResidence) : null]
              .filter(Boolean)
              .join(", ");
            return (
              <li key={p.id}>
                <Link
                  href={`/perfis/${p.id}`}
                  className="group surface flex h-full flex-col gap-4 p-5 transition-colors hover:border-line-strong hover:bg-ink-850"
                >
                  <div className="flex items-start gap-3">
                    <ProfileAvatar name={p.personal?.fullName ?? p.label} accent={p.accentColor} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate text-sm font-semibold text-fg">{p.label}</h2>
                        <ArrowUpRight className="size-3.5 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                      </div>
                      <p className="truncate text-[13px] text-fg-muted">{p.personal?.fullName}</p>
                    </div>
                    <Badge>{RELATION_LABELS[p.relation]}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {p.age !== null ? <Badge tone={p.isMinor ? "warning" : "neutral"}>{p.age} anos{p.isMinor ? " · menor" : ""}</Badge> : <Badge>Idade não informada</Badge>}
                    {location ? <Badge>{location}</Badge> : null}
                    {p.nationalities.map((n) => (
                      <Badge key={n.id} tone="blue">
                        {countryName(n.countryCode)}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-auto">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="text-fg-subtle">Prontidão do perfil</span>
                      <span className="text-fg-muted num">{c.score}%</span>
                    </div>
                    <Meter value={c.score} label={`Prontidão do perfil ${p.label}`} tone={c.score >= 80 ? "success" : "accent"} />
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
