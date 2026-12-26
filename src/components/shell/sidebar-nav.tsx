"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  BellRing,
  Briefcase,
  CalendarDays,
  ChartLine,
  Code,
  Compass,
  Cpu,
  DatabaseZap,
  FileChartColumn,
  FileText,
  FolderLock,
  Globe2,
  GraduationCap,
  Hammer,
  Layers,
  LayoutDashboard,
  Mail,
  MessageSquareText,
  MailCheck,
  Plane,
  Plug,
  Presentation,
  Puzzle,
  Radar,
  Rocket,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sprout,
  TrendingUp,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };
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
      { href: "/oportunidades", label: "Todas as oportunidades", icon: Layers },
      { href: "/oportunidades/pesquisa", label: "Pesquisar vagas", icon: Search },
      { href: "/oportunidades/categoria/empregos", label: "Empregos", icon: Briefcase },
      { href: "/oportunidades/categoria/estagios", label: "Estágios", icon: GraduationCap },
      { href: "/oportunidades/categoria/programas-de-formacao", label: "Programas de formação", icon: Sprout },
      { href: "/oportunidades/categoria/internacionais", label: "Internacionais", icon: Plane },
      { href: "/candidaturas", label: "Candidaturas", icon: Send },
    ],
  },
  {
    label: "Eventos",
    items: [
      { href: "/eventos", label: "Descobrir eventos", icon: Compass },
      { href: "/eventos/calendario", label: "Calendário", icon: CalendarDays },
      { href: "/eventos/categoria/workshops", label: "Workshops", icon: Hammer },
      { href: "/eventos/categoria/congressos", label: "Congressos", icon: Presentation },
      { href: "/eventos/categoria/empreendedorismo", label: "Empreendedorismo", icon: Rocket },
      { href: "/eventos/categoria/tecnologia", label: "Tecnologia", icon: Code },
    ],
  },
  {
    label: "Operações",
    items: [{ href: "/operacoes", label: "Operações", icon: Radar }],
  },
  {
    label: "Inteligência",
    items: [
      { href: "/inteligencia", label: "Mercado de trabalho", icon: ChartLine },
      { href: "/inteligencia/paises", label: "Análise de países", icon: Globe2 },
      { href: "/inteligencia/profissoes", label: "Profissões em alta", icon: TrendingUp },
      { href: "/inteligencia/relatorios", label: "Relatórios", icon: FileChartColumn },
    ],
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
      { href: "/configuracoes/automacao", label: "Limites de automação", icon: SlidersHorizontal },
      { href: "/configuracoes/notificacoes", label: "Avisos fora do Farol", icon: BellRing },
      { href: "/configuracoes/integracoes", label: "Integrações", icon: Plug },
      { href: "/configuracoes/integracoes/extensao", label: "Extensão do navegador", icon: Puzzle },
      { href: "/configuracoes/integracoes/gmail", label: "Envio pelo Gmail", icon: MailCheck },
    ],
  },
];

/** Item do menu da página aberta: o endereço mais específico (Integrações não acende em Integrações › Extensão). */
function activeHref(pathname: string): string | null {
  const matches = NAV.flatMap((g) => g.items.map((i) => i.href)).filter((href) => pathname === href || pathname.startsWith(`${href}/`));
  return matches.sort((a, b) => b.length - a.length)[0] ?? null;
}

export function SidebarNav({ unread, onNavigate }: { unread: number; onNavigate?: (href: string) => void }) {
  const current = activeHref(usePathname());
  return (
    <nav aria-label="Navegação principal" className="flex flex-col gap-5">
      {NAV.map((group) => (
        <div key={group.label}>
          <p className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle/80">{group.label}</p>
          <ul className="flex flex-col gap-px">
            {group.items.map((item) => {
              const active = item.href === current;
              const Icon = item.icon;
              const count = item.href === "/notificacoes" ? unread : 0;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => onNavigate?.(item.href)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
                      active ? "bg-white/[0.06] text-fg" : "text-fg-muted hover:bg-white/[0.03] hover:text-fg",
                    )}
                  >
                    {active ? <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent" /> : null}
                    <Icon className={cn("size-4 shrink-0", active ? "text-accent" : "text-fg-subtle group-hover:text-fg-muted")} aria-hidden />
                    <span className="truncate">{item.label}</span>
                    {count > 0 ? <span className="ml-auto rounded-md bg-accent/15 px-1.5 text-[11px] font-medium text-accent num">{count > 99 ? "99+" : count}</span> : null}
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
