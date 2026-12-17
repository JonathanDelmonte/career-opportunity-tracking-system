import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Construction } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { moduleByKey } from "@/modules/platform/modules";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";

/**
 * Página honesta para um módulo ainda não liberado: diz o que ele fará, em que fase chega e o
 * que falta — sem dados de exemplo, botões decorativos ou integrações simuladas.
 */
export async function ModuleUnavailable({
  moduleKey,
  eyebrow,
  title,
  children,
}: {
  moduleKey: string;
  eyebrow: string;
  title?: string;
  children?: ReactNode;
}) {
  const m = moduleByKey(moduleKey);
  const user = await requireUser();
  const activeId = await resolveActiveProfileId(user.id, user.activeProfileId);
  const prepare = (m.prepare ?? [])
    .map((p) => ("section" in p ? (activeId ? { label: p.label, href: `/perfis/${activeId}/${p.section}` } : null) : p))
    .filter((p): p is { label: string; href: string } => p !== null);

  return (
    <>
      <PageHeader eyebrow={eyebrow} title={title ?? m.title} description={m.summary} />
      <div className="flex max-w-3xl flex-col gap-6">
        <Notice icon={<Construction />} title={`Ainda não disponível — chega na fase ${m.phase}`}>
          {m.pending}
        </Notice>
        {children}
        {prepare.length ? (
          <Panel title="O que já dá para adiantar" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {prepare.map((p) => (
                <li key={p.href + p.label}>
                  <Link href={p.href} className="group flex items-center gap-3 px-5 py-3 text-[13px] text-fg-muted hover:text-fg">
                    <span className="flex-1">{p.label}</span>
                    <ArrowRight className="size-4 text-fg-subtle group-hover:text-fg" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
