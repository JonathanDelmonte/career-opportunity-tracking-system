import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Circle, ShieldAlert, FileText, ArrowRight } from "lucide-react";
import { getProfile } from "@/modules/profiles/loader";
import { profileCompleteness } from "@/modules/profiles/completeness";
import { eligibilityFor, workRightsFor } from "@/modules/profiles/derived";
import { prisma } from "@/lib/db";
import { countryName, countryOptions } from "@/lib/countries";
import { formatRelative } from "@/lib/dates";
import { Panel, Notice } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { EligibilityList } from "@/components/profiles/eligibility-panel";
import { WorkRightsPanel } from "@/components/profiles/work-rights-panel";

export const metadata: Metadata = { title: "Perfil" };

const EVAL_COUNTRIES = ["BR", "IT", "DE", "FR", "ES", "PT", "NL", "BE", "IE", "SE", "DK", "US", "GB", "CA"];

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
  const completeness = profileCompleteness(p);
  const pending = completeness.items.filter((i) => !i.done);
  const residence = p.personal?.countryOfResidence ?? "BR";
  const evalCountry = sp.pais && /^[A-Z]{2}$/.test(sp.pais) ? sp.pais : residence;
  const elig = eligibilityFor(p, evalCountry);
  const rights = workRightsFor(p);
  const resumes = await prisma.resume.findMany({
    where: { profileId: p.id },
    orderBy: [{ kind: "asc" }, { updatedAt: "desc" }],
    select: { id: true, title: true, kind: true, language: true, updatedAt: true },
  });
  const skillCounts = {
    PROVEN: p.skills.filter((s) => s.status === "PROVEN").length,
    PRACTICED: p.skills.filter((s) => s.status === "PRACTICED").length,
    LEARNING: p.skills.filter((s) => s.status === "LEARNING").length,
  };
  const countryChoices = countryOptions().filter((c) => EVAL_COUNTRIES.includes(c.value) || c.value === residence);

  return (
    <div className="flex flex-col gap-6">
      {sp.criado ? (
        <Notice tone="success" icon={<CheckCircle2 />} title="Perfil criado">
          Um currículo mestre foi criado automaticamente. Complete as seções abaixo — o currículo é montado a partir delas.
        </Notice>
      ) : null}

      {p.isMinor && !p.personal?.guardianConsentAt ? (
        <Notice tone="warning" icon={<ShieldAlert />} title="Perfil de menor de idade">
          Registre o responsável legal e a autorização dele: o tratamento deve atender ao melhor interesse do adolescente (LGPD art. 14), e
          contratos de aprendizagem e estágio exigem a participação do responsável.{" "}
          <Link href={`/perfis/${p.id}/dados#responsavel`} className="text-fg underline underline-offset-2">
            Registrar autorização
          </Link>
        </Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel
            title="Prontidão do perfil"
            description="Quanto do perfil está preenchido para gerar currículos e, na fase 3, calcular compatibilidade."
            actions={<span className="text-xl font-semibold tracking-tight text-fg num">{completeness.score}%</span>}
          >
            <Meter value={completeness.score} label="Prontidão do perfil" tone={completeness.score >= 80 ? "success" : "accent"} />
            {pending.length ? (
              <ul className="mt-4 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {completeness.items.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} className="group flex items-center gap-2 text-[13px]">
                      {i.done ? (
                        <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
                      ) : (
                        <Circle className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                      )}
                      <span className={i.done ? "text-fg-subtle" : "text-fg-muted group-hover:text-fg"}>{i.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[13px] text-fg-muted">Tudo preenchido. Mantenha as informações atualizadas.</p>
            )}
          </Panel>

          <Panel
            title="Elegibilidade por tipo de oportunidade"
            description={
              p.age === null
                ? "Informe a data de nascimento para avaliar as regras por idade."
                : `Regras legais para ${p.age} anos em ${countryName(evalCountry)}. A avaliação considera idade e matrícula escolar — nunca o texto das vagas.`
            }
            actions={
              <form className="flex items-center gap-2" method="get">
                <label htmlFor="pais" className="sr-only">
                  País da oportunidade
                </label>
                <Select id="pais" name="pais" defaultValue={evalCountry} className="h-8 w-40 text-[13px]">
                  {countryChoices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </Select>
                <button type="submit" className={buttonClass("secondary", "sm")}>
                  Avaliar
                </button>
              </form>
            }
          >
            {elig.input.enrolled === null ? (
              <p className="mb-3 text-xs text-fg-subtle">
                Matrícula escolar não informada — cadastre a formação atual para avaliar estágio e aprendizagem com precisão.
              </p>
            ) : null}
            <EligibilityList results={elig.results} priorities={elig.priorities} />
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Onde pode trabalhar" description="Derivado das nacionalidades e autorizações cadastradas.">
            <WorkRightsPanel summary={rights} />
          </Panel>

          <Panel title="Conteúdo do perfil">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              {[
                ["Formações", p.educations.length, "formacao"],
                ["Experiências", p.experiences.length, "experiencias"],
                ["Projetos", p.projects.length, "projetos"],
                ["Certificações", p.certifications.length, "certificacoes"],
                ["Idiomas", p.languages.length, "idiomas"],
                ["Instruções", p.instructions.length, "instrucoes"],
              ].map(([label, n, slug]) => (
                <div key={slug as string}>
                  <dt className="text-fg-subtle">{label}</dt>
                  <dd>
                    <Link href={`/perfis/${p.id}/${slug}`} className="text-base font-semibold text-fg num hover:text-accent">
                      {n}
                    </Link>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-[13px] text-fg-subtle">Competências</p>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="success">{skillCounts.PROVEN} comprovadas</Badge>
                <Badge tone="blue">{skillCounts.PRACTICED} praticadas</Badge>
                <Badge tone="warning">{skillCounts.LEARNING} em desenvolvimento</Badge>
              </div>
            </div>
          </Panel>

          <Panel
            title="Currículos"
            actions={
              <Link href="/curriculos" className="text-xs text-fg-subtle hover:text-fg">
                Todos
              </Link>
            }
            bodyClassName="p-2"
          >
            <ul>
              {resumes.map((r) => (
                <li key={r.id}>
                  <Link href={`/curriculos/${r.id}`} className="group flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-white/[0.03]">
                    <FileText className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-fg">{r.title}</span>
                      <span className="block text-[11px] text-fg-subtle">
                        {r.kind === "MASTER" ? "Mestre" : "Variante"} · {r.language} · editado {formatRelative(r.updatedAt)}
                      </span>
                    </span>
                    <ArrowRight className="size-3.5 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
