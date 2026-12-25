"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { PickerPanel } from "@/components/ui/picker-panel";
import { SECTIONS, SECTION_GROUPS, sectionHref } from "./sections";

type Counts = Partial<Record<string, number>>;

function useCurrentSection(profileId: string) {
  const pathname = usePathname();
  return SECTIONS.find((s) => s.slug && pathname.startsWith(sectionHref(profileId, s.slug))) ?? SECTIONS[0]!;
}

function SectionList({ profileId, counts, current, onNavigate }: { profileId: string; counts: Counts; current: string; onNavigate?: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      {SECTION_GROUPS.map((group, i) => (
        <div key={group.title ?? i}>
          {group.title ? <p className="px-2.5 pb-1 text-xs text-fg-subtle">{group.title}</p> : null}
          <ul className="flex flex-col gap-0.5">
            {group.items.map(({ slug, label, icon: Icon }) => {
              const active = slug === current;
              const count = counts[slug];
              return (
                <li key={slug}>
                  <Link
                    href={sectionHref(profileId, slug)}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex h-11 items-center gap-2.5 rounded-lg px-2.5 text-[15px] transition-colors lg:h-9 lg:text-[13px]",
                      active ? "bg-accent/[0.1] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
                    )}
                  >
                    <Icon className={cn("size-[18px] shrink-0 lg:size-4", active ? "text-accent" : "text-fg-subtle group-hover:text-fg-muted")} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {count ? <span className="num text-[13px] font-normal text-fg-subtle lg:text-xs">{count}</span> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Menu das seções do perfil: coluna fixa em telas largas; nas menores, um botão que abre a lista. */
export function ProfileNav({ profileId, counts }: { profileId: string; counts: Counts }) {
  const current = useCurrentSection(profileId);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const Icon = current.icon;

  useEffect(() => {
    if (open) panelRef.current?.focus({ preventScroll: true });
  }, [open]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className="max-lg:mb-4">
      <nav aria-label="Seções do perfil" className="scrollbar-thin sticky top-9 hidden max-h-[calc(100dvh-4.5rem)] overflow-y-auto lg:block">
        <SectionList profileId={profileId} counts={counts} current={current.slug} />
      </nav>

      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-12 w-full items-center gap-3 rounded-xl border border-line-strong bg-ink-850 px-3.5 text-left hover:border-white/25 lg:hidden"
      >
        <Icon className="size-[18px] shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{current.label}</span>
        <span className="text-[13px] text-fg-subtle">Seções</span>
        <ChevronDown className={cn("size-4 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <PickerPanel anchor={buttonRef} panelRef={panelRef} onClose={close} title="Seções do perfil" maxHeight={640}>
          <nav
            aria-label="Seções do perfil"
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="scrollbar-thin min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 pt-2"
          >
            <SectionList profileId={profileId} counts={counts} current={current.slug} onNavigate={() => setOpen(false)} />
          </nav>
        </PickerPanel>
      ) : null}
    </div>
  );
}

/** Convite para continuar preenchendo, no fim de cada seção. */
export function NextSection({ profileId }: { profileId: string }) {
  const current = useCurrentSection(profileId);
  const next = SECTIONS[SECTIONS.indexOf(current) + 1];
  if (!current.slug || !next || next.slug === "configuracoes") return null;
  return (
    <div className="mt-8 flex justify-end border-t border-line pt-4">
      <Link
        href={sectionHref(profileId, next.slug)}
        className="group inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm text-fg-muted transition-colors hover:bg-white/[0.04] hover:text-fg"
      >
        Próxima seção: <span className="font-medium text-fg">{next.label}</span>
        <ArrowRight className="size-4 text-accent transition-transform group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </div>
  );
}
