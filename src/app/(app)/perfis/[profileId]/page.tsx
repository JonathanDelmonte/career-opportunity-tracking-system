import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ArrowRight, ChevronRight, FileText, PartyPopper, Plus, ShieldAlert } from "lucide-react";
import { prisma } from "@/lib/db";
import { countryOptions } from "@/lib/countries";
import { formatRelative } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { getProfile } from "@/modules/profiles/loader";
import { nextSteps, profileCompleteness, type CompletenessItem } from "@/modules/profiles/completeness";
import { eligibilityFor, workRightsFor } from "@/modules/profiles/derived";
import { sectionSummaries, type SectionSummary } from "@/modules/profiles/overview";
import { Notice } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { ProgressRing } from "@/components/ui/progress-ring";
import { CountrySwitch } from "@/components/profiles/country-switch";
import { EligibilityPanel } from "@/components/profiles/eligibility-panel";
import { SECTIONS, sectionHref } from "@/components/profiles/sections";
import { WorkRightsList } from "@/components/profiles/work-rights-panel";

export const metadata: Metadata = { title: "Perfil" };

/** Países com regras de idade e trabalho cadastradas. */
const RULE_COUNTRIES = ["BR", "IT", "DE", "FR", "ES", "PT", "NL", "BE", "IE", "SE", "DK", "US", "GB", "CA"];

const sectionOf = (slug: string) => SECTIONS.find((s) => s.slug === slug.split("#")[0]) ?? SECTIONS[0]!;

function Card({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("surface min-w-0 p-5 sm:p-6", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-fg">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const MoreLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="shrink-0 rounded text-[13px] text-fg-muted hover:text-fg">
    {children}
  </Link>
);

function Progress({ score, steps }: { score: number; steps: CompletenessItem[] }) {
  return (
    <section className="surface p-5 sm:p-6" aria-labelledby="h-progresso">
      <div className="flex items-center gap-5">
        <ProgressRing value={score} label="Perfil preenchido" />
        <div className="min-w-0">
          <h2 id="h-progresso" className="text-lg font-semibold leading-snug tracking-tight text-fg">
            {steps.length ? "Deixe o perfil completo" : "Perfil completo"}
          </h2>
          <p className="mt-1 text-sm leading-snug text-fg-subtle">
            {steps.length
              ? `${steps.length === 1 ? "Falta 1 item" : `Faltam ${steps.length} itens`}${steps.length > 3 ? ". Comece por estes:" : "."}`
              : "Está tudo preenchido. É só manter atualizado."}
          </p>
        </div>
      </div>
      {steps.length ? (
        <ol className="mt-5 flex flex-col gap-2">
          {steps.slice(0, 3).map((s) => {
            const Icon = sectionOf(s.section).icon;
            return (
              <li key={s.key}>
                <Link href={s.href} className="group flex items-center gap-3.5 rounded-xl bg-white/[0.03] p-3 transition-colors hover:bg-white/[0.06]">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-fg">{s.label}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{s.why}</span>
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-fg-subtle transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}

function SectionTile({ profileId, summary }: { profileId: string; summary: SectionSummary }) {
  const { label, icon: Icon } = sectionOf(summary.slug);
  const filled = summary.detail !== "";
  return (
    <Link
      href={sectionHref(profileId, summary.slug)}
      className={cn(
        "group flex h-full items-center gap-3.5 rounded-2xl border p-4 transition-colors",
        filled ? "border-line bg-ink-900 hover:border-white/[0.16] hover:bg-ink-850" : "border-dashed border-white/[0.12] hover:border-accent/50 hover:bg-white/[0.02]",
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-[18px]",
          filled ? "bg-accent/10 text-accent" : "bg-white/[0.04] text-fg-subtle",
        )}
      >
        <Icon aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-fg">{label}</span>
        <span className={cn("mt-0.5 line-clamp-2 text-[13px] leading-snug", summary.incomplete ? "text-warning" : "text-fg-subtle")}>{filled ? summary.detail : "Adicionar"}</span>
      </span>
      {filled ? (
        <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-fg" aria-hidden />
      ) : (
        <Plus className="size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-accent" aria-hidden />
      )}
    </Link>
  );
}

export default async function ProfileOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ profileId: string }>;
  searchParams: Promise<{ pais?: string; criado?: string }>;
}) {
  const { profileId } = await params;
  const sp = await searchParams;
  const p = await getProfile(profileId);
  const { score, items } = profileCompleteness(p);
  const residence = p.personal?.countryOfResidence ?? "BR";
  const country = sp.pais && /^[A-Z]{2}$/.test(sp.pais) ? sp.pais : residence;
  const { input, results, priorities } = eligibilityFor(p, country);
  const rights = workRightsFor(p);
  const resumes = await prisma.resume.findMany({
    where: { profileId: p.id },
    orderBy: [{ kind: "asc" }, { updatedAt: "desc" }],
    select: { id: true, title: true, kind: true, language: true, updatedAt: true },
  });

  return (
    <div className="@container flex flex-col gap-6">
      {sp.criado ? (
        <Notice tone="success" icon={<PartyPopper />} title="Perfil criado">
          O currículo já existe e se monta sozinho com o que você preencher aqui.
        </Notice>
      ) : null}
      {p.isMinor && !p.personal?.guardianConsentAt ? (
        <Notice tone="warning" icon={<ShieldAlert />} title="Falta a autorização do responsável">
          Registre o responsável legal e a autorização dele. Os dados devem ser usados no melhor interesse do adolescente (LGPD, art. 14), e contratos de
          estágio e aprendizagem precisam da participação do responsável.
          <ButtonLink href={`/perfis/${p.id}/dados#responsavel`} size="sm" className="mt-3 flex w-fit">
            Registrar autorização
          </ButtonLink>
        </Notice>
      ) : null}

      <Progress score={score} steps={nextSteps(items)} />

      <section aria-label="Seções do perfil">
        <ul className="grid grid-cols-1 gap-3 @md:grid-cols-2">
          {sectionSummaries(p, items).map((s) => (
            <li key={s.slug} className="min-w-0">
              <SectionTile profileId={p.id} summary={s} />
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
        <Card title="Onde dá para trabalhar" action={rights.rights.length ? <MoreLink href={`/perfis/${p.id}/nacionalidades`}>Ver detalhes</MoreLink> : null}>
          {rights.rights.length ? (
            <WorkRightsList summary={rights} />
          ) : (
            <p className="text-sm leading-relaxed text-fg-subtle">
              <Link href={`/perfis/${p.id}/nacionalidades`} className="text-accent underline-offset-2 hover:underline">
                Informe a nacionalidade
              </Link>{" "}
              para ver em quais países dá para trabalhar sem visto.
            </p>
          )}
        </Card>
        <Card title="Currículos">
          {resumes.length ? (
            <ul className="-mx-2 flex flex-col gap-1">
              {resumes.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link href={`/curriculos/${r.id}`} className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-white/[0.04]">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-fg-muted">
                      <FileText className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-fg">{r.title}</span>
                      <span className="block truncate text-[13px] text-fg-subtle">
                        {r.kind === "MASTER" ? "Principal" : "Variação"} · {languageName(r.language)} · {formatRelative(r.updatedAt)}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-fg-subtle group-hover:text-fg" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-fg-subtle">Nenhum currículo neste perfil.</p>
          )}
        </Card>
      </div>

      <section className="surface p-5 sm:p-6" aria-labelledby="h-regras">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 id="h-regras" className="text-base font-semibold tracking-tight text-fg">
              {p.age === null ? "O que a lei permite" : `O que a lei permite aos ${p.age} anos`}
            </h2>
            <p className="mt-0.5 text-[13px] text-fg-subtle">Tipos de vaga, conforme a idade, os estudos e o país.</p>
          </div>
          {p.age === null ? null : (
            <CountrySwitch key={country} value={country} options={countryOptions().filter((c) => RULE_COUNTRIES.includes(c.value) || c.value === residence || c.value === country)} />
          )}
        </div>
        {p.age === null ? (
          <p className="text-sm text-fg-subtle">
            <Link href={`/perfis/${p.id}/dados`} className="text-accent underline-offset-2 hover:underline">
              Informe a data de nascimento
            </Link>{" "}
            para ver as regras.
          </p>
        ) : (
          <>
            <EligibilityPanel results={results} priorities={priorities} />
            {input.enrolled === null ? (
              <p className="mt-5 text-[13px] text-fg-subtle">
                Para estágio e aprendizagem a resposta depende dos estudos.{" "}
                <Link href={`/perfis/${p.id}/formacao`} className="text-accent underline-offset-2 hover:underline">
                  Adicione a formação
                </Link>
                .
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
