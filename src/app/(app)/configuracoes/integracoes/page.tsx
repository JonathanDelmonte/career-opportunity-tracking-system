import type { Metadata } from "next";
import Link from "next/link";
import { Plug } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Notice, PageHeader } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Integrações" };

// Estado real das integrações. Nenhuma está conectada nesta fase; cada uma chega com a fase indicada.
const INTEGRATIONS = [
  {
    name: "Fontes de oportunidades",
    detail: "APIs públicas e fontes oficiais de vagas, estágios, bolsas e programas, cada uma com sua credencial e seus termos de uso.",
    phase: 2,
    href: "/oportunidades",
  },
  {
    name: "Provedores de IA",
    detail: "Chave de API de um provedor para análises, currículos personalizados e cartas.",
    phase: 3,
    href: "/configuracoes/provedores-ia",
  },
  { name: "Calendário", detail: "Prazos de candidaturas e eventos na sua agenda, conectada por OAuth.", phase: 5, href: "/eventos/calendario" },
  {
    name: "Caixa de e-mail",
    detail: "Leitura de respostas de candidaturas somente com sua autorização explícita, por OAuth — nunca com a sua senha.",
    phase: 7,
    href: null,
  },
];

export default function IntegrationsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Configurações"
        title="Integrações"
        description="Conexões com serviços externos. Sempre que existir, usamos o login oficial do serviço (OAuth) em vez de senhas, e senhas de plataformas externas nunca são guardadas em texto puro."
      />
      <div className="flex max-w-3xl flex-col gap-6">
        <Notice icon={<Plug />} title="Nenhuma integração conectada">
          Nesta fase a plataforma funciona apenas com os dados que você cadastra. As integrações abaixo chegam nas fases indicadas.
        </Notice>
        <ul className="surface divide-y divide-line">
          {INTEGRATIONS.map((i) => (
            <li key={i.name} className="flex items-start gap-3 px-5 py-3.5">
              <span className="min-w-0 flex-1">
                {i.href ? (
                  <Link href={i.href} className="block text-[13px] text-fg hover:text-accent">
                    {i.name}
                  </Link>
                ) : (
                  <span className="block text-[13px] text-fg">{i.name}</span>
                )}
                <span className="mt-0.5 block text-xs leading-relaxed text-fg-subtle">{i.detail}</span>
              </span>
              <Badge>Fase {i.phase}</Badge>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
