import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { CirclePause, ListOrdered, Mail, TriangleAlert } from "lucide-react";
import { formatDayTime } from "@/lib/timezone";
import type { sendingAttention } from "@/modules/applications/attention";
import type { SettingsView } from "@/modules/applications/settings";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { ResumeSending } from "./resume-sending";

const TONES = { warning: "text-warning", danger: "text-danger", accent: "text-accent", neutral: "text-fg-subtle" } as const;

function Row({ icon, tone, title, children, action }: { icon: ReactNode; tone: keyof typeof TONES; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={cn("mt-0.5 shrink-0 [&_svg]:size-[18px]", TONES[tone])} aria-hidden>
          {icon}
        </span>
        <div className="min-w-0 text-[13px] leading-relaxed">
          <p className="font-medium text-fg">{title}</p>
          {children ? <div className="text-fg-muted">{children}</div> : null}
        </div>
      </div>
      {action ? <div className="shrink-0 max-sm:pl-[30px]">{action}</div> : null}
    </li>
  );
}

/** O que está parado ou esperando a pessoa. Sem nada pendente, não ocupa espaço. */
export function Attention({
  profileId,
  data,
  settings,
  now,
}: {
  profileId: string;
  data: Awaited<ReturnType<typeof sendingAttention>>;
  settings: Pick<SettingsView, "pausedAt" | "pausedReason" | "timeZone">;
  now: Date;
}) {
  const { uncertain, forms, emails, nextEmailAt, extensionConnected } = data;
  const paused = settings.pausedAt !== null;
  if (!paused && !uncertain.length && !forms && !emails) return null;
  return (
    <ul aria-label="Precisa de atenção" className="surface divide-y divide-line">
      {paused ? (
        <Row icon={<CirclePause />} tone="warning" title="Os envios estão em pausa" action={<ResumeSending profileId={profileId} />}>
          {settings.pausedReason ?? "Nada sai pelo Farol até você retomar."}
        </Row>
      ) : null}
      {uncertain.length ? (
        <Row icon={<TriangleAlert />} tone="danger" title={uncertain.length === 1 ? "Um envio precisa ser conferido" : `${uncertain.length} envios precisam ser conferidos`}>
          Não deu para confirmar se a candidatura saiu. Confira no site ou no seu e-mail e registre o resultado:{" "}
          {uncertain.slice(0, 5).map((a, i) => (
            <span key={a.id}>
              {i ? ", " : ""}
              <Link href={`/candidaturas/${a.id}`} className="text-fg underline decoration-white/25 underline-offset-2 hover:decoration-fg">
                {a.title}
              </Link>
            </span>
          ))}
          {uncertain.length > 5 ? ` e mais ${uncertain.length - 5}` : ""}.
        </Row>
      ) : null}
      {forms ? (
        <Row
          icon={<ListOrdered />}
          tone="accent"
          title={forms === 1 ? "1 formulário aprovado espera a extensão" : `${forms} formulários aprovados esperam a extensão`}
          action={
            extensionConnected ? null : (
              <Link href="/configuracoes/integracoes/extensao" className={buttonClass("accent", "sm")}>
                Conectar a extensão
              </Link>
            )
          }
        >
          {extensionConnected
            ? "No Chrome ou no Edge, abra o painel do Farol, vá em Fila e clique em “Começar a fila”."
            : "Quem abre e preenche os formulários é a extensão do Farol, no seu navegador."}
        </Row>
      ) : null}
      {emails ? (
        <Row icon={<Mail />} tone="neutral" title={emails === 1 ? "1 e-mail aprovado na fila" : `${emails} e-mails aprovados na fila`}>
          {paused
            ? `${emails === 1 ? "Sai" : "Saem"} quando você retomar os envios.`
            : nextEmailAt && nextEmailAt > now
              ? `O próximo sai ${formatDayTime(nextEmailAt, now, settings.timeZone)}, dentro dos seus limites.`
              : "O próximo sai em instantes, dentro dos seus limites."}
        </Row>
      ) : null}
    </ul>
  );
}
