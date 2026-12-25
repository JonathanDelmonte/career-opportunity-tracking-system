"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { activateProfileAction, followProfileAction } from "@/modules/profiles/actions";
import { profileNames } from "@/modules/profiles/naming";
import { cn } from "@/lib/utils";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";

export interface SwitcherProfile {
  id: string;
  label: string;
  fullName: string | null;
  age: number | null;
  accentColor: string;
}

/** Segunda linha: o apelido, se houver; senão, a idade. */
function Who({ profile, detailed }: { profile: SwitcherProfile; detailed?: boolean }) {
  const { name, nickname } = profileNames(profile);
  const detail = [nickname, profile.age === null ? null : `${profile.age} anos`].filter(Boolean).join(" · ");
  return (
    <span className="min-w-0 flex-1">
      <span className={cn("block truncate text-[13px] text-fg", detailed && "font-medium")}>{name}</span>
      {detail ? <span className="block truncate text-xs text-fg-subtle">{detail}</span> : null}
    </span>
  );
}

export function ProfileSwitcher({ profiles, activeId }: { profiles: SwitcherProfile[]; activeId: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  // Na página de um perfil, o menu mostra esse perfil, e ele passa a ser o ativo no resto do site.
  const viewedId = pathname.startsWith("/perfis/") ? profiles.find((p) => p.id === pathname.split("/")[2])?.id : undefined;
  const currentId = viewedId ?? activeId;
  const active = profiles.find((p) => p.id === currentId) ?? null;

  useEffect(() => {
    if (viewedId && viewedId !== activeId) startTransition(() => followProfileAction(viewedId));
  }, [viewedId, activeId]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!profiles.length) {
    return (
      <Link
        href="/perfis/novo"
        className="flex h-11 items-center gap-2.5 rounded-xl border border-dashed border-line-strong px-3 text-[13px] text-fg-muted hover:text-fg hover:border-white/25"
      >
        <Plus className="size-4" aria-hidden /> Criar primeiro perfil
      </Link>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-ink-850 px-2.5 py-2 text-left transition-colors hover:border-line-strong hover:bg-ink-800"
      >
        {active ? (
          <>
            <ProfileAvatar name={active.fullName ?? active.label} accent={active.accentColor} />
            <Who profile={active} detailed />
          </>
        ) : (
          <span className="min-w-0 flex-1 text-[13px] text-fg">Selecione um perfil</span>
        )}
        <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="Perfis"
          className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-line-strong bg-ink-800 p-1 shadow-2xl shadow-black/50 animate-rise"
        >
          {profiles.map((p) => (
            <form key={p.id} action={activateProfileAction}>
              <input type="hidden" name="profileId" value={p.id} />
              <input type="hidden" name="next" value={pathname.startsWith("/perfis/") ? `/perfis/${p.id}` : pathname} />
              <button
                type="submit"
                role="option"
                aria-selected={p.id === currentId}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.05]"
              >
                <ProfileAvatar name={p.fullName ?? p.label} accent={p.accentColor} size="sm" />
                <Who profile={p} />
                {p.id === currentId ? <Check className="size-4 text-accent" aria-hidden /> : null}
              </button>
            </form>
          ))}
          <div className="my-1 h-px bg-line" />
          <Link
            href="/perfis/novo"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg"
          >
            <Plus className="size-4" aria-hidden /> Novo perfil
          </Link>
        </div>
      ) : null}
    </div>
  );
}
