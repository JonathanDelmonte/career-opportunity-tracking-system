"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { slug: "", label: "Visão geral" },
  { slug: "dados", label: "Dados pessoais" },
  { slug: "formacao", label: "Formação" },
  { slug: "experiencias", label: "Experiências" },
  { slug: "projetos", label: "Projetos" },
  { slug: "competencias", label: "Competências" },
  { slug: "idiomas", label: "Idiomas" },
  { slug: "certificacoes", label: "Certificações" },
  { slug: "nacionalidades", label: "Nacionalidades" },
  { slug: "preferencias", label: "Preferências" },
  { slug: "instrucoes", label: "Instruções" },
  { slug: "configuracoes", label: "Configurações" },
];

export function ProfileNav({ profileId, counts }: { profileId: string; counts: Partial<Record<string, number>> }) {
  const pathname = usePathname();
  const base = `/perfis/${profileId}`;
  return (
    <nav aria-label="Seções do perfil" className="-mx-4 mb-7 overflow-x-auto scrollbar-thin border-b border-line px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {TABS.map((t) => {
          const href = t.slug ? `${base}/${t.slug}` : base;
          const active = t.slug ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
          const count = counts[t.slug];
          return (
            <li key={t.slug}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-10 items-center gap-1.5 px-2.5 text-[13px] transition-colors",
                  active ? "text-fg" : "text-fg-subtle hover:text-fg-muted",
                )}
              >
                {t.label}
                {count ? <span className="text-[11px] text-fg-subtle num">{count}</span> : null}
                {active ? <span aria-hidden className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" /> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
