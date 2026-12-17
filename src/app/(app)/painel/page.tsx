import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Circle, FileDown, Plus, Upload, UsersRound } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { profileCompleteness, type CompletenessItem } from "@/modules/profiles/completeness";
import { formatBytes } from "@/modules/documents/service";
import { TEMPLATE_INFO } from "@/modules/resumes/config";
import { PLATFORM_MODULES } from "@/modules/platform/modules";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { ActivityList } from "@/components/activity/activity-list";

export const metadata: Metadata = { title: "Painel" };

const KIND = { MASTER: { label: "Mestre", tone: "accent" }, VARIANT: { label: "Variante", tone: "neutral" }, TAILORED: { label: "Personalizado", tone: "blue" } } as const;

/** Por que cada pendência do perfil importa (texto dos próximos passos). */
const WHY: Record<string, string> = {
  birthDate: "A idade é sempre calculada a partir dela e define as regras legais aplicáveis.",
  location: "Usada nas buscas por região e no cabeçalho do currículo.",
  contact: "Aparece no currículo e nas candidaturas.",
  phone: "Aparece no cabeçalho do currículo.",
  links: "LinkedIn, GitHub ou portfólio no cabeçalho do currículo.",
  headline: "A linha logo abaixo do nome no currículo.",
  summary: "O resumo do topo do currículo (80 caracteres ou mais).",
  nationality: "Define onde você pode trabalhar sem visto, como no caso da cidadania europeia.",
  education: "Base do currículo e das regras de estágio e aprendizagem.",
  experience: "Base do currículo e, na fase 3, da análise de compatibilidade.",
  skills: "Usadas no currículo e na comparação com os requisitos das vagas.",
  languages: "Idiomas e níveis, que pesam em oportunidades no exterior.",
  preferences: "Áreas e cargos desejados orientam as buscas da fase 2.",
  instructions: "Regras que a IA deve seguir ao gerar documentos (fase 3).",
  guardian: "Obrigatória para perfis de menores de idade.",
};

type Step = { key: string; label: string; detail: string; href: string };

function Figure({ label, value, detail, href, children }: { label: string; value: ReactNode; detail?: ReactNode; href: string; children?: ReactNode }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col gap-1.5 bg-ink-900 px-5 py-4 transition-colors hover:bg-ink-850">
      <span className="flex items-center justify-between gap-2 text-[13px] text-fg-subtle">
        {label}
        <ArrowRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </span>
      <span className="text-2xl font-semibold leading-none tracking-tight text-fg">{value}</span>
      {children}
      {detail ? <span className="truncate text-xs text-fg-subtle">{detail}</span> : null}
    </Link>
  );
}

export default async function DashboardPage() {
  const user = await requireUser();
  const activeId = await resolveActiveProfileId(user.id, user.activeProfileId);
  const now = new Date();

  const [profile, profiles, resumes, docs, unread, notifications, recent] = await Promise.all([
    activeId ? loadProfileAggregate(user.id, activeId) : null,
    prisma.profile.findMany({ where: { userId: user.id }, select: { id: true, label: true } }),
    activeId
      ? prisma.resume.findMany({
          where: { profileId: activeId },
          orderBy: [{ kind: "asc" }, { updatedAt: "desc" }],
          select: {
            id: true,
            title: true,
            kind: true,
            language: true,
            template: true,
            updatedAt: true,
            versions: { where: { origin: "EXPORT" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          },
        })
      : [],
    activeId ? prisma.document.aggregate({ where: { profileId: activeId }, _count: { _all: true }, _sum: { sizeBytes: true } }) : null,
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.notification.count({ where: { userId: user.id } }),
    prisma.auditLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, action: true, entityType: true, profileId: true, createdAt: true },
    }),
  ]);
  const profileLabels = new Map(profiles.map((p) => [p.id, p.label]));
  const firstName = user.name.split(/\s+/)[0] ?? user.name;

  if (!profile) {
    return (
      <>
        <PageHeader eyebrow="Visão geral" title={`Olá, ${firstName}`} description="Comece criando um perfil: cada pessoa tem dados, currículos e documentos próprios." />
        <Panel>
          <EmptyState
            icon={<UsersRound />}
            title="Nenhum perfil ainda"
            description="O perfil é a fonte de tudo: o currículo mestre é montado a partir dele e, nas próximas fases, as buscas e análises também."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href="/perfis/novo" variant="primary" size="sm">
                  <Plus /> Criar perfil
                </ButtonLink>
              </div>
            }
          />
        </Panel>
      </>
    );
  }

  const completeness = profileCompleteness(profile);
  const master = resumes.find((r) => r.kind === "MASTER");
  const variants = resumes.length - (master ? 1 : 0);

  const steps: Step[] = completeness.items
    .filter((i) => !i.done)
    .sort((a: CompletenessItem, b: CompletenessItem) => b.weight - a.weight)
    .slice(0, 3)
    .map((i) => ({ key: i.key, label: i.label, detail: WHY[i.key] ?? "Complete no perfil.", href: i.href }));
  if (!user.totpEnabled)
    steps.push({
      key: "2fa",
      label: "Verificação em duas etapas",
      detail: "Protege a conta e os dados dos perfis mesmo se a senha vazar.",
      href: "/configuracoes/seguranca",
    });
  if (master && master.versions.length === 0)
    steps.push({
      key: "export",
      label: "Revisar e exportar o currículo mestre",
      detail: "Confira a prévia e baixe em PDF ou DOCX; cada exportação vira uma versão.",
      href: `/curriculos/${master.id}`,
    });

  const place = [profile.personal?.city, profile.personal?.state].filter(Boolean).join(", ");
  const summary = [profile.personal?.fullName ?? profile.label, profile.age !== null ? `${profile.age} anos` : null, place || null]
    .filter(Boolean)
    .join(" · ");
  const docCount = docs?._count._all ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Visão geral"
        title={`Olá, ${firstName}`}
        description={
          <>
            Perfil ativo: <span className="text-fg">{profile.label}</span>
            {summary ? <> — {summary}</> : null}
          </>
        }
        actions={
          <ButtonLink href={`/perfis/${profile.id}`} size="sm">
            Abrir perfil
          </ButtonLink>
        }
      />

      <section aria-label="Resumo" className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        <Figure label="Prontidão do perfil" value={`${completeness.score}%`} href={`/perfis/${profile.id}`}>
          <Meter value={completeness.score} label="Prontidão do perfil" tone={completeness.score >= 80 ? "success" : "accent"} className="mt-1" />
        </Figure>
        <Figure
          label="Currículos"
          value={resumes.length}
          href="/curriculos"
          detail={master ? `1 mestre${variants ? ` · ${variants} ${variants === 1 ? "variante" : "variantes"}` : ""}` : "Nenhum currículo mestre"}
        />
        <Figure
          label="Documentos"
          value={docCount}
          href="/documentos"
          detail={docCount ? `${formatBytes(docs?._sum.sizeBytes ?? 0)} criptografados` : "Nenhum arquivo enviado"}
        />
        <Figure
          label="Notificações não lidas"
          value={unread}
          href="/notificacoes"
          detail={notifications ? `${notifications} no total` : "Nenhuma notificação"}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Próximos passos" description="O que mais falta, com base nos dados reais do perfil e da conta.">
            {steps.length ? (
              <ol className="flex flex-col divide-y divide-line">
                {steps.slice(0, 5).map((s) => (
                  <li key={s.key}>
                    <Link href={s.href} className="group flex items-start gap-3 py-3 first:pt-0">
                      <Circle className="mt-0.5 size-4 shrink-0 text-fg-subtle group-hover:text-accent" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-fg">{s.label}</span>
                        <span className="block text-xs leading-5 text-fg-subtle">{s.detail}</span>
                      </span>
                      <ArrowRight className="mt-0.5 size-4 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-[13px] text-fg-muted">Tudo em dia: perfil completo, conta protegida e currículo exportado.</p>
            )}
          </Panel>

          <Panel
            title="Currículos do perfil"
            description="Montados a partir dos dados do perfil; o mestre nunca é alterado automaticamente."
            actions={
              <ButtonLink href="/curriculos/importar" size="sm" variant="ghost">
                <Upload /> Importar
              </ButtonLink>
            }
            bodyClassName="p-0"
          >
            {resumes.length ? (
              <ul className="divide-y divide-line">
                {resumes.slice(0, 4).map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <Link href={`/curriculos/${r.id}`} className="text-sm font-medium text-fg hover:text-accent">
                        {r.title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge>
                        <Badge>{RESUME_LOCALES.find((l) => l.value === r.language)?.label ?? r.language}</Badge>
                        <Badge>{TEMPLATE_INFO[r.template].label}</Badge>
                        <span className="text-[11px] text-fg-subtle">
                          editado {formatRelative(r.updatedAt, now)}
                          {r.versions[0] ? ` · exportado ${formatRelative(r.versions[0].createdAt, now)}` : " · ainda não exportado"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <a href={`/api/v1/resumes/${r.id}/export?format=pdf`} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg [&_svg]:size-4">
                        <FileDown aria-hidden /> PDF
                      </a>
                      <ButtonLink href={`/curriculos/${r.id}`} size="sm">
                        Abrir
                      </ButtonLink>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-fg-muted">Este perfil ainda não tem currículos.</p>
            )}
            {resumes.length > 4 ? (
              <div className="border-t border-line px-5 py-3">
                <Link href="/curriculos" className="text-[13px] text-fg-muted hover:text-fg">
                  Ver todos os {resumes.length} currículos
                </Link>
              </div>
            ) : null}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel
            title="Atividade recente"
            actions={
              <Link href="/atividades" className="text-[13px] text-fg-muted hover:text-fg">
                Ver tudo
              </Link>
            }
          >
            {recent.length ? (
              <ActivityList entries={recent} profileLabels={profileLabels} now={now} />
            ) : (
              <p className="text-[13px] text-fg-muted">Nenhuma atividade registrada.</p>
            )}
          </Panel>

          <Panel title="Módulos" description="O que já funciona e o que chega nas próximas fases." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {PLATFORM_MODULES.map((m) => (
                <li key={m.key}>
                  <Link href={m.href} className="flex items-center gap-3 px-5 py-2.5 hover:bg-white/[0.02]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-fg">{m.title}</span>
                      <span className="block truncate text-xs text-fg-subtle">{m.statusLine}</span>
                    </span>
                    {m.status === "available" ? <Badge tone="success">Disponível</Badge> : <Badge>Fase {m.phase}</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
