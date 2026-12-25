"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { logoutAction } from "@/modules/auth/actions";
import { cn, initials } from "@/lib/utils";
import { SidebarNav } from "./sidebar-nav";
import { ProfileSwitcher, type SwitcherProfile } from "./profile-switcher";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-ink-700" />
        <path d="M16 6l3 5h-6l3-5z" className="fill-accent" />
        <path d="M13 12h6l1.6 14h-9.2L13 12z" className="fill-fg" />
        <path d="M12.2 19h7.6" className="stroke-ink-700" strokeWidth="1.6" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight text-fg">Farol</span>
    </span>
  );
}

function SidebarContent({
  user,
  profiles,
  activeProfileId,
  unread,
  onNavigate,
}: {
  user: { name: string; email: string };
  profiles: SwitcherProfile[];
  activeProfileId: string | null;
  unread: number;
  onNavigate?: (href: string) => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="px-4 pt-4 pb-3">
        <Link href="/painel" onClick={() => onNavigate?.("/painel")} className="inline-flex rounded-md">
          <Logo />
        </Link>
      </div>
      <div className="px-3 pb-3">
        <ProfileSwitcher profiles={profiles} activeId={activeProfileId} />
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin px-2 pb-4 pt-1">
        <SidebarNav unread={unread} onNavigate={onNavigate} />
      </div>
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="inline-flex size-8 items-center justify-center rounded-full bg-ink-700 text-[11px] font-semibold text-fg-muted">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-fg">{user.name}</p>
            <p className="truncate text-[11px] text-fg-subtle">{user.email}</p>
          </div>
          <form action={logoutAction}>
            <button
              type="submit"
              title="Sair"
              aria-label="Sair"
              className="inline-flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.05] hover:text-fg"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  children,
  user,
  profiles,
  activeProfileId,
  unread,
}: {
  children: ReactNode;
  user: { name: string; email: string };
  profiles: SwitcherProfile[];
  activeProfileId: string | null;
  unread: number;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  // O menu móvel fecha quando a tela nova chega (ajuste de estado durante a renderização, sem efeito em cascata).
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMobileOpen(false);
  }
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const sidebar = { user, profiles, activeProfileId, unread };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-ink-900/60 lg:block">
        <SidebarContent {...sidebar} />
      </aside>

      {/* Barra superior móvel */}
      <div className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-ink-950/85 px-4 backdrop-blur-md lg:hidden">
        <Link href="/painel">
          <Logo />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Abrir menu"
          aria-expanded={mobileOpen}
          className="inline-flex size-9 items-center justify-center rounded-lg text-fg-muted hover:bg-white/[0.05] hover:text-fg"
        >
          <Menu className="size-5" aria-hidden />
        </button>
      </div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/60 animate-fade-in" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[82%] max-w-[300px] border-r border-line bg-ink-900 animate-rise">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Fechar menu"
              className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.05] hover:text-fg"
            >
              <X className="size-4" aria-hidden />
            </button>
            {/* Na tela que já está aberta não há o que esperar. */}
            <SidebarContent {...sidebar} onNavigate={(href) => href === pathname && setMobileOpen(false)} />
          </div>
        </div>
      ) : null}

      <main className="min-w-0 glow-top">
        <div className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</div>
      </main>
    </div>
  );
}
