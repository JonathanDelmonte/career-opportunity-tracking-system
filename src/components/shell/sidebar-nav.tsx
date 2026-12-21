"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  Briefcase,
  CalendarDays,
  ChartLine,
  Compass,
  Cpu,
  DatabaseZap,
  FileText,
  FolderLock,
  LayoutDashboard,
  Mail,
  MessageSquareText,
  Plug,
  Radar,
  Send,
  ShieldCheck,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon; phase?: number; badge?: number };
type NavGroup = { label: string; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    label: "Visão geral",
    items: [
      { href: "/painel", label: "Painel", icon: LayoutDashboard },
      { href: "/atividades", label: "Atividades recentes", icon: Activity },
      { href: "/notificacoes", label: "Notificações", icon: Bell },
    ],
  },
  {
    label: "Oportunidades",
    items: [
      { href: "/oportunidades", label: "Oportunidades", icon: Briefcase },
      { href: "/candidaturas", label: "Candidaturas", icon: Send, phase: 4 },
    ],
  },
  {
    label: "Eventos",
    items: [
      { href: "/eventos", label: "Descobrir eventos", icon: Compass, phase: 5 },
      { href: "/eventos/calendario", label: "Calendário", icon: CalendarDays, phase: 5 },
    ],
  },
  {
    label: "Operações",
    items: [{ href: "/operacoes", label: "Operações", icon: Radar }],
  },
  {
    label: "Inteligência",
    items: [{ href: "/inteligencia", label: "Mercado e países", icon: ChartLine, phase: 6 }],
  },
  {
    label: "Perfis",
    items: [
      { href: "/perfis", label: "Perfis", icon: UsersRound },
      { href: "/curriculos", label: "Currículos", icon: FileText },
      { href: "/cartas", label: "Cartas de apresentação", icon: Mail },
      { href: "/respostas", label: "Banco de respostas", icon: MessageSquareText },
      { href: "/documentos", label: "Documentos", icon: FolderLock },
    ],
  },
  {
    label: "Configurações",
    items: [
      { href: "/configuracoes/seguranca", label: "Segurança", icon: ShieldCheck },
      { href: "/configuracoes/privacidade", label: "Privacidade e dados", icon: DatabaseZap },
      { href: "/configuracoes/provedores-ia", label: "Provedores de IA", icon: Cpu },
      { href: "/configuracoes/integracoes", label: "Integrações", icon: Plug },
    ],
  },
];

function isActive(pathname: string, href: string) {
  if (href === "/eventos") return pathname === "/eventos";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav({ unread, onNavigate }: { unread: number; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Navegação principal" className="flex flex-col gap-5">
      {NAV.map((group) => (
        <div key={group.label}>
          <p className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle/80">{group.label}</p>
          <ul className="flex flex-col gap-px">
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const Icon = item.icon;
              const count = item.href === "/notificacoes" ? unread : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
                      active ? "bg-white/[0.06] text-fg" : "text-fg-muted hover:bg-white/[0.03] hover:text-fg",
                    )}
                  >
                    {active ? <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent" /> : null}
                    <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-fg-subtle group-hover:text-fg-muted")} aria-hidden />
                    <span className="truncate">{item.label}</span>
                    {count > 0 ? (
                      <span className="ml-auto rounded-md bg-accent/15 px-1.5 text-[11px] font-medium text-accent num">{count > 99 ? "99+" : count}</span>
                    ) : item.phase ? (
                      <span
                        className="ml-auto rounded px-1 text-[10px] font-medium text-fg-subtle/80 border border-line"
                        title={`Disponível na fase ${item.phase}`}
                      >
                        F{item.phase}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
