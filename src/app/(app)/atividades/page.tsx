import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Activity } from "lucide-react";
import { prisma } from "@/lib/db";
import { DEFAULT_TIME_ZONE } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Prisma } from "@/generated/prisma/client";
import { requireUser } from "@/modules/auth/dal";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { ButtonLink } from "@/components/ui/button";
import { ActivityList, type ActivityEntry } from "@/components/activity/activity-list";

export const metadata: Metadata = { title: "Atividades recentes" };

const PAGE_SIZE = 50;

const CATEGORIES: { key: string; label: string; prefixes: string[] | null }[] = [
  { key: "todas", label: "Todas", prefixes: null },
  { key: "acesso", label: "Acesso e segurança", prefixes: ["auth.", "consent."] },
  { key: "perfis", label: "Perfis", prefixes: ["profile."] },
  { key: "curriculos", label: "Currículos", prefixes: ["resume."] },
  { key: "documentos", label: "Documentos", prefixes: ["document."] },
  { key: "conta", label: "Conta e dados", prefixes: ["account."] },
];

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("pt-BR", { timeZone: DEFAULT_TIME_ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric" });

function groupByDay(entries: ActivityEntry[], now: Date) {
  const today = dayKey.format(now);
  const yesterday = dayKey.format(new Date(now.getTime() - 86_400_000));
  const groups: { key: string; label: string; entries: ActivityEntry[] }[] = [];
  for (const e of entries) {
    const key = dayKey.format(e.createdAt);
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) {
      const label = key === today ? "Hoje" : key === yesterday ? "Ontem" : dayLabel.format(e.createdAt);
      g = { key, label, entries: [] };
      groups.push(g);
    }
    g.entries.push(e);
  }
  return groups;
}

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ categoria?: string; antes?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const category = CATEGORIES.find((c) => c.key === sp.categoria) ?? CATEGORIES[0]!;

  const where: Prisma.AuditLogWhereInput = {
    userId: user.id,
    ...(category.prefixes ? { OR: category.prefixes.map((p) => ({ action: { startsWith: p } })) } : {}),
  };
  // O cursor só vale se for um registro do próprio usuário.
  const cursor = sp.antes
    ? await prisma.auditLog.findFirst({ where: { id: sp.antes, userId: user.id }, select: { id: true } })
    : null;

  const [rows, profiles] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
      select: { id: true, action: true, entityType: true, profileId: true, createdAt: true, metadata: true, ipAddress: true, userAgent: true },
    }),
    prisma.profile.findMany({ where: { userId: user.id }, select: { id: true, label: true } }),
  ]);
  const hasMore = rows.length > PAGE_SIZE;
  const entries = rows.slice(0, PAGE_SIZE);
  const now = new Date();
  const profileLabels = new Map(profiles.map((p) => [p.id, p.label]));
  const qs = (params: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
    const s = u.toString();
    return s ? `/atividades?${s}` : "/atividades";
  };

  return (
    <>
      <PageHeader
        eyebrow="Visão geral"
        title="Atividades recentes"
        description="Histórico das ações na sua conta: acessos, alterações em perfis, currículos e documentos. Serve para você conferir se tudo foi feito por você; a exportação completa fica em Privacidade e dados."
      />

      <nav aria-label="Categorias" className="mb-4 flex flex-wrap gap-1.5">
        {CATEGORIES.map((c) => (
          <Link
            key={c.key}
            href={qs({ categoria: c.key === "todas" ? undefined : c.key })}
            aria-current={c.key === category.key ? "page" : undefined}
            className={cn(
              "inline-flex h-7 items-center rounded-md border px-2.5 text-[13px] transition-colors",
              c.key === category.key ? "border-line-strong bg-white/[0.07] text-fg" : "border-line text-fg-muted hover:text-fg",
            )}
          >
            {c.label}
          </Link>
        ))}
      </nav>

      {entries.length ? (
        <div className="surface divide-y divide-line">
          {groupByDay(entries, now).map((g) => (
            <section key={g.key} aria-label={g.label} className="px-5 py-4">
              <h2 className="mb-3 text-xs font-medium uppercase tracking-[0.06em] text-fg-subtle first-letter:uppercase">{g.label}</h2>
              <ActivityList entries={g.entries} profileLabels={profileLabels} detailed now={now} />
            </section>
          ))}
        </div>
      ) : (
        <div className="surface">
          <EmptyState icon={<Activity />} title="Nada por aqui" description="Nenhuma atividade registrada nesta categoria." />
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        {sp.antes ? (
          <ButtonLink href={qs({ categoria: category.prefixes ? category.key : undefined })} size="sm" variant="ghost">
            Voltar ao início
          </ButtonLink>
        ) : (
          <span />
        )}
        {hasMore ? (
          <ButtonLink href={qs({ categoria: category.prefixes ? category.key : undefined, antes: entries[entries.length - 1]!.id })} size="sm">
            Mais antigas
          </ButtonLink>
        ) : null}
      </div>
    </>
  );
}
