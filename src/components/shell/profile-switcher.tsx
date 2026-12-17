"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { activateProfileAction } from "@/modules/profiles/actions";
import { cn, initials } from "@/lib/utils";

export interface SwitcherProfile {
  id: string;
  label: string;
  fullName: string | null;
  age: number | null;
  accentColor: string;
}

export const ACCENT_DOT: Record<string, string> = {
  cyan: "bg-accent",
  violet: "bg-[#a78bfa]",
  amber: "bg-warning",
  emerald: "bg-success",
  rose: "bg-danger",
  sky: "bg-blue",
};

export function ProfileAvatar({ name, accent, size = "md" }: { name: string; accent: string; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-lg border border-line-strong bg-ink-700 font-semibold text-fg",
        size === "md" ? "size-8 text-xs" : "size-6 text-[10px]",
      )}
    >
      {initials(name)}
      <span className={cn("absolute -bottom-0.5 -right-0.5 size-2 rounded-full ring-2 ring-ink-900", ACCENT_DOT[accent] ?? "bg-accent")} />
    </span>
  );
}

export function ProfileSwitcher({ profiles, activeId }: { profiles: SwitcherProfile[]; activeId: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const active = profiles.find((p) => p.id === activeId) ?? null;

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
        {active ? <ProfileAvatar name={active.fullName ?? active.label} accent={active.accentColor} /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-fg">{active?.label ?? "Selecione um perfil"}</span>
          <span className="block truncate text-[11px] text-fg-subtle">
            {active?.fullName ?? ""}
            {active?.age != null ? ` · ${active.age} anos` : ""}
          </span>
        </span>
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
                aria-selected={p.id === activeId}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.05]"
              >
                <ProfileAvatar name={p.fullName ?? p.label} accent={p.accentColor} size="sm" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-fg">{p.label}</span>
                {p.id === activeId ? <Check className="size-4 text-accent" aria-hidden /> : null}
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
