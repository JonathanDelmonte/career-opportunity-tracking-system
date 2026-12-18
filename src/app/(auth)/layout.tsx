import type { ReactNode } from "react";
import { Lock, ShieldCheck, Scale } from "lucide-react";
import { Logo } from "@/components/shell/app-shell";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden border-r border-line bg-ink-900 lg:flex lg:flex-col lg:justify-between p-12 glow-top">
        <Logo />
        <div className="max-w-md">
          <h2 className="text-[28px] font-semibold leading-tight tracking-tight text-fg">
            Oportunidades e eventos, encontrados com critério — e com seus dados sob seu controle.
          </h2>
          <ul className="mt-8 flex flex-col gap-4 text-sm text-fg-muted">
            <li className="flex gap-3">
              <Lock className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <span>Dados pessoais e documentos criptografados (AES-256-GCM) e perfis totalmente separados.</span>
            </li>
            <li className="flex gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <span>Nenhuma informação fictícia: indicadores mostram apenas o que existe de fato.</span>
            </li>
            <li className="flex gap-3">
              <Scale className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <span>Regras de elegibilidade para menores e de livre circulação na UE com base legal citada.</span>
            </li>
          </ul>
        </div>
        <p className="text-xs text-fg-subtle">Uso pessoal · LGPD · Exportação e exclusão de dados a qualquer momento</p>
      </div>
      <main className="flex min-h-dvh items-center justify-center px-5 py-12">
        <div className="w-full max-w-[380px] animate-rise">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
