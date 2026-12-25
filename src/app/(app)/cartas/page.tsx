import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { CheckCircle2, Mail } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatRelative } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Cartas de apresentação" };

const LOCALE_LABEL = new Map<string, string>(RESUME_LOCALES.map((l) => [l.value, l.label]));

export default async function LettersPage({ searchParams }: { searchParams: Promise<{ excluida?: string }> }) {
  const user = await requireUser();
  const [sp, activeId] = await Promise.all([searchParams, resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = activeId ? await prisma.profile.findFirst({ where: { id: activeId, userId: user.id }, select: { id: true, label: true } }) : null;
  const [letters, changed] = profile
    ? await Promise.all([
        prisma.coverLetter.findMany({
          where: { profileId: profile.id },
          orderBy: { createdAt: "desc" },
          select: { id: true, title: true, language: true, createdAt: true, match: { select: { opportunity: { select: { title: true, company: true } } } } },
        }),
        prisma.coverLetter.findMany({ where: { profileId: profile.id, generatedBody: { not: "" }, NOT: { generatedBody: { equals: prisma.coverLetter.fields.body } } }, select: { id: true } }),
      ])
    : [[], []];
  const edited = new Set(changed.map((l) => l.id));

  return (
    <>
      <PageHeader
        title="Cartas de apresentação"
        description={`Geradas pela IA para vagas específicas, a partir do perfil${profile ? ` ${profile.label}` : ""} e das instruções permanentes dele. Cada carta pode ser editada à vontade.`}
      />
      {sp.excluida ? (
        <Notice tone="success" icon={<CheckCircle2 />} className="mb-6">
          Carta excluída.
        </Notice>
      ) : null}
      {letters.length === 0 ? (
        <EmptyState
          icon={<Mail />}
          title="Nenhuma carta ainda"
          description="Abra uma vaga em Oportunidades e use “Gerar carta de apresentação”. A carta usa só o que está no perfil."
          action={
            <Link href="/oportunidades" className={buttonClass("secondary", "sm")}>
              Ver oportunidades
            </Link>
          }
        />
      ) : (
        <Panel bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {letters.map((l) => (
              <li key={l.id}>
                <Link href={`/cartas/${l.id}`} className="flex flex-col gap-1 px-5 py-3 hover:bg-white/[0.02]">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-fg">{l.title}</span>
                    {edited.has(l.id) ? <Badge>Editada</Badge> : null}
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {LOCALE_LABEL.get(l.language) ?? l.language} · {formatRelative(l.createdAt)}
                    {l.match ? ` · ${l.match.opportunity.title}${l.match.opportunity.company ? ` — ${l.match.opportunity.company}` : ""}` : ""}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
