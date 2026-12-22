import type { ReactNode } from "react";
import { FileText, ImageIcon, Mail, MessageSquareText } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { formatBytes } from "@/lib/utils";
import type { ApplicationDetail } from "@/modules/applications/service";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { DownloadLink } from "@/components/ui/download-link";
import { Panel } from "@/components/ui/layout";
import { SettleUncertain } from "./send-actions";

type Submission = ApplicationDetail["submissions"][number];

const METHOD = { EXTENSION: "Pela extensão do navegador", EMAIL: "Pelo seu Gmail", MANUAL: "Registrada por você" } as const;
const EVIDENCE: Record<string, string> = {
  confirmation_page: "o site mostrou a confirmação",
  person: "confirmado por você",
  mail_service: "aceito pelo Gmail",
};
const LOCALE_LABEL = new Map<string, string>(RESUME_LOCALES.map((l) => [l.value, l.label]));

const fileUrl = (id: string) => `/api/v1/applications/files/${id}`;

function FileRow({ icon, title, detail, file }: { icon: ReactNode; title: string; detail: string; file: { id: string; sizeBytes: number } | null }) {
  return (
    <div className="flex items-center gap-3 py-2.5 first:pt-0">
      <span className="text-fg-subtle [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-fg">{title}</p>
        <p className="truncate text-xs text-fg-subtle">{detail}</p>
      </div>
      {file ? (
        <DownloadLink href={fileUrl(file.id)} className={buttonClass("ghost", "sm")}>
          Baixar
        </DownloadLink>
      ) : null}
    </div>
  );
}

function Sent({ s, timeZone, ask }: { s: Submission; timeZone: string; ask: boolean }) {
  const resumeDetail = [
    s.resumeVersion ? `Versão ${s.resumeVersion}` : null,
    s.resumeLanguage ? (LOCALE_LABEL.get(s.resumeLanguage) ?? s.resumeLanguage) : null,
    s.resumeFile ? `PDF de ${formatBytes(s.resumeFile.sizeBytes)}` : null,
  ].filter(Boolean);
  const host = s.url ? new URL(s.url).hostname.replace(/^www\./, "") : null;
  return (
    <article className="flex flex-col gap-3 px-5 py-4">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="text-sm font-medium text-fg">{s.sentAt ? formatDateTime(s.sentAt, "pt-BR", timeZone) : "Sem data"}</h3>
        <span className="text-[13px] text-fg-muted">
          {METHOD[s.method]}
          {s.evidence && s.method !== "MANUAL" ? `, ${EVIDENCE[s.evidence] ?? s.evidence}` : ""}
        </span>
        {s.approvedBy === "RULE" ? <Badge>Modo automático</Badge> : null}
        {s.status === "UNCERTAIN" ? <Badge tone="danger">A conferir</Badge> : null}
      </header>
      {s.status === "UNCERTAIN" && ask ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] leading-relaxed text-fg-muted">{s.error ?? "Não deu para confirmar o envio."} A candidatura saiu?</p>
          <SettleUncertain submissionId={s.id} />
        </div>
      ) : null}
      <div className="divide-y divide-line">
        <FileRow icon={<FileText />} title={s.resumeTitle ?? "Currículo não informado"} detail={resumeDetail.length ? resumeDetail.join(" · ") : "Sem arquivo guardado neste envio"} file={s.resumeFile} />
        {s.letterFile ? <FileRow icon={<Mail />} title="Carta de apresentação" detail={`PDF de ${formatBytes(s.letterFile.sizeBytes)}`} file={s.letterFile} /> : null}
      </div>
      {s.email ? (
        <Disclosure icon={<Mail />} title={s.email.subject} summary={`E-mail para ${s.email.to}`}>
          <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-fg-muted">{s.email.body}</p>
        </Disclosure>
      ) : s.letterText && !s.letterFile ? (
        <Disclosure icon={<Mail />} title="Carta de apresentação" summary="Enviada como texto no formulário">
          <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-fg-muted">{s.letterText}</p>
        </Disclosure>
      ) : null}
      {s.answers.length ? (
        <Disclosure icon={<MessageSquareText />} title="Respostas fornecidas" summary={`${s.answers.length} ${s.answers.length === 1 ? "resposta" : "respostas"} como foram para o formulário`}>
          <dl className="flex flex-col gap-3">
            {s.answers.map((a, i) => (
              <div key={i}>
                <dt className="break-words text-xs text-fg-subtle">{a.question}</dt>
                <dd className="mt-0.5 whitespace-pre-line break-words text-[13px] leading-relaxed text-fg">{a.value}</dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      ) : null}
      {s.screenshotFile ? (
        <Disclosure icon={<ImageIcon />} title="Imagem da página" summary="Como ficou depois do envio">
          <a href={`${fileUrl(s.screenshotFile.id)}?inline=1`} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- arquivo privado, servido pela rota com a sessão da pessoa */}
            <img src={`${fileUrl(s.screenshotFile.id)}?inline=1`} alt="Página da vaga depois do envio" loading="lazy" className="block w-full" />
          </a>
        </Disclosure>
      ) : null}
      {host && s.method !== "EMAIL" ? <p className="truncate text-xs text-fg-subtle">Endereço: {host}</p> : null}
    </article>
  );
}

/**
 * O que foi enviado: data, documentos, respostas e a prova do envio, como estavam na hora. Com `ask`, a
 * pergunta de um envio sem confirmação fica aqui: depois da preparação, o painel de envio não aparece.
 */
export function SentRecord({ submissions, timeZone, ask }: { submissions: Submission[]; timeZone: string; ask: boolean }) {
  const sent = submissions.filter((s) => s.status === "SENT" || s.status === "UNCERTAIN");
  if (!sent.length) return null;
  return (
    <Panel title="O que foi enviado" description="Cópia guardada na hora do envio. Mudar o currículo depois não altera este registro." bodyClassName="divide-y divide-line">
      {sent.map((s) => (
        <Sent key={s.id} s={s} timeZone={timeZone} ask={ask} />
      ))}
    </Panel>
  );
}
