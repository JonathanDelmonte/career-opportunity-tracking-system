import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { CircleAlert, Clock, ExternalLink, Hourglass, ListOrdered, Mail, MessageCircleQuestion, Puzzle, ShieldAlert } from "lucide-react";
import { atSite, type PlatformInfo } from "@/modules/applications/channel";
import type { EmailDraft } from "@/modules/applications/service";
import type { TextGroup } from "@/modules/applications/texts";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { buttonClass } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { DownloadLink } from "@/components/ui/download-link";
import { Notice, Panel } from "@/components/ui/layout";
import { AlreadySent } from "./already-sent";
import { EmailWay } from "./email-way";
import { ApproveButton, SettleUncertain, SwitchChannel, UndoApproval } from "./send-actions";

export interface SendPanelData {
  applicationId: string;
  profileId: string;
  channel: "FORM" | "PORTAL" | "EMAIL";
  site: PlatformInfo;
  /** Página do formulário, ou da vaga quando o endereço dele não é conhecido. */
  formUrl: string;
  resumeId: string | null;
  /** Menor de idade sem a autorização do responsável registrada. */
  guardianMissing: boolean;
  /** O que falta para aprovar. */
  problem: string | null;
  latest: { id: string; status: string; method: string; waitText: string | null; error: string | null } | null;
  /** Por que nada sai agora, se for o caso. */
  limits: string | null;
  extensionConnected: boolean;
  autoSubmit: boolean;
  email: { draft: EmailDraft | null; sender: "ok" | "pending" | "error" | null } | null;
  /** Endereço para onde o anúncio pede o currículo. */
  adEmail: string | null;
  texts: TextGroup[];
  nowInput: string;
}

/** Situação do último envio: na fila, saindo, incerto ou com falha. */
function Situation({ data }: { data: SendPanelData }) {
  const { latest } = data;
  if (!latest) return null;
  const email = latest.method === "EMAIL";
  if (latest.status === "QUEUED")
    return (
      <Notice tone="accent" icon={email ? <Mail /> : <ListOrdered />} title={email ? "Aprovada: o e-mail está na fila" : "Aprovada: está na fila da extensão"}>
        <p>
          {email
            ? latest.waitText
              ? `Sai ${latest.waitText}, dentro dos seus limites.`
              : data.limits
                ? `${data.limits} O e-mail sai depois disso.`
                : "Sai em instantes, dentro dos seus limites."
            : "Abra o painel do Farol no Chrome ou no Edge, vá em Fila e clique em “Começar a fila”. Ela abre e preenche um formulário por vez."}
        </p>
        {!email && data.limits ? <p className="mt-1">{data.limits}</p> : null}
        {latest.error && latest.error !== data.limits ? <p className="mt-1 text-fg-subtle">{latest.error}</p> : null}
        <div className="mt-3">
          <UndoApproval applicationId={data.applicationId} />
        </div>
      </Notice>
    );
  if (latest.status === "SENDING")
    return (
      <Notice tone="accent" icon={<Hourglass />} title={email ? "Enviando o e-mail" : "A extensão está com este formulário aberto"}>
        {email ? "O resultado aparece aqui em alguns segundos." : "O registro aparece aqui assim que o site confirmar."}
      </Notice>
    );
  if (latest.status === "UNCERTAIN")
    return (
      <Notice tone="danger" icon={<MessageCircleQuestion />} title="A candidatura saiu?">
        <p>
          {latest.error ?? "Não deu para confirmar o envio."} O Farol não tenta de novo sozinho, para não mandar duas vezes.
        </p>
        <div className="mt-3">
          <SettleUncertain submissionId={latest.id} />
        </div>
      </Notice>
    );
  if (latest.status === "FAILED")
    return (
      <Notice tone="danger" icon={<CircleAlert />} title="O último envio não saiu">
        {latest.error ?? "Tente aprovar de novo."}
      </Notice>
    );
  return null;
}

const outside = { target: "_blank", rel: "noopener noreferrer nofollow" } as const;

function Block({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function FormWay({ data }: { data: SendPanelData }) {
  const { site, extensionConnected, problem, latest } = data;
  const queued = latest?.status === "QUEUED";
  return (
    <>
      <p className="text-[13px] leading-relaxed text-fg-muted">{site.help}</p>
      {!extensionConnected && !data.guardianMissing ? (
        <Notice tone="neutral" icon={<Puzzle />} title="Conecte a extensão para o Farol preencher por você">
          <p>Sem ela, use os textos abaixo para preencher à mão.</p>
          <Link href="/configuracoes/integracoes/extensao" className={buttonClass("secondary", "sm", "mt-2")}>
            Conectar a extensão
          </Link>
        </Notice>
      ) : null}
      <Block>
        <a href={data.formUrl} {...outside} className={buttonClass(queued ? "secondary" : "accent")}>
          {extensionConnected ? "Abrir e preencher" : "Abrir o formulário"} <ExternalLink aria-hidden />
        </a>
        {extensionConnected && !queued ? <ApproveButton profileId={data.profileId} applicationId={data.applicationId} label="Aprovar para a fila" primary={false} disabled={Boolean(problem)} /> : null}
        <AlreadySent applicationId={data.applicationId} nowInput={data.nowInput} />
      </Block>
      {extensionConnected ? (
        <p className="text-[13px] leading-relaxed text-fg-subtle">
          Na página, abra o painel do Farol: ele reconhece a vaga, preenche os campos e para antes do Enviar. Pela fila, as aprovadas são preenchidas uma atrás da outra
          {data.autoSubmit ? ", e o envio só é automático onde não há login, teste, CAPTCHA nem aceite." : "."}
        </p>
      ) : null}
    </>
  );
}

function CopyWay({ data }: { data: SendPanelData }) {
  return (
    <>
      <Notice tone="neutral" icon={<ShieldAlert />} title={`No ${data.site.label}, quem preenche é você`}>
        Os termos deste site não permitem preenchimento automático, e usar automação arrisca a sua conta. O Farol deixa tudo pronto para copiar.
      </Notice>
      <Block>
        <a href={data.formUrl} {...outside} className={buttonClass("accent")}>
          Abrir a vaga <ExternalLink aria-hidden />
        </a>
        {data.resumeId ? (
          <DownloadLink href={`/api/v1/resumes/${data.resumeId}/export?format=pdf`} className={buttonClass("secondary")}>
            Baixar o currículo
          </DownloadLink>
        ) : null}
        <AlreadySent applicationId={data.applicationId} nowInput={data.nowInput} />
      </Block>
    </>
  );
}

function Texts({ groups }: { groups: TextGroup[] }) {
  return (
    <div className="flex flex-col divide-y divide-line rounded-xl border border-line-strong">
      {groups.map((g, i) => (
        <details key={g.title} open={i === 0 || undefined} className="group">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 text-[13px] font-medium text-fg hover:bg-white/[0.02]">
            <span aria-hidden className="text-fg-subtle transition-transform group-open:rotate-90">
              ›
            </span>
            {g.title} <span className="num font-normal text-fg-subtle">{g.items.length}</span>
          </summary>
          <ul className="flex flex-col divide-y divide-line px-4 pb-2">
            {g.items.map((item, n) => (
              <li key={n} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="break-words text-xs text-fg-subtle">{item.label}</p>
                  <p className="mt-0.5 line-clamp-4 whitespace-pre-line break-words text-[13px] leading-relaxed text-fg">{item.value}</p>
                </div>
                <CopyButton text={item.value} name={item.label} className="shrink-0" />
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

/** Como esta candidatura sai, conforme o site: formulário, portal com login, só copiar ou e-mail. */
export function SendPanel({ data }: { data: SendPanelData }) {
  const { channel, site, latest, problem } = data;
  const byEmail = channel === "EMAIL";
  const copyOnly = !byEmail && site.fill === "copy";
  const blocked = latest?.status === "SENDING" || latest?.status === "UNCERTAIN";
  const approvable = !data.guardianMissing && !copyOnly && latest?.status !== "QUEUED";
  const showTexts = !byEmail && (copyOnly || !data.extensionConnected) && data.texts.length > 0;
  return (
    <Panel
      id="enviar"
      title="Enviar"
      description={byEmail ? "O anúncio pede o currículo por e-mail." : `A candidatura é feita ${atSite(site)}.`}
    >
      <div className="flex flex-col gap-4">
        {data.guardianMissing ? (
          <GuardianNotice profileId={data.profileId}>
            Perfis de menor de idade só enviam pelo Farol depois dela. Enquanto isso, dá para preparar tudo aqui e fazer o envio com o responsável.
          </GuardianNotice>
        ) : null}
        <Situation data={data} />
        {!blocked ? (
          <>
            {problem && approvable ? (
              <p className="flex items-start gap-2 text-[13px] text-warning">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Antes de aprovar: {problem}
              </p>
            ) : null}
            {data.limits && approvable ? (
              <p className="flex items-start gap-2 text-[13px] text-fg-muted">
                <Clock className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden /> {data.limits}
              </p>
            ) : null}
            {byEmail ? (
              data.email?.draft ? (
                <EmailWay
                  applicationId={data.applicationId}
                  profileId={data.profileId}
                  draft={data.email.draft}
                  sender={data.email.sender}
                  offerGmail={!data.guardianMissing}
                  queued={latest?.status === "QUEUED"}
                  problem={problem}
                  resumeId={data.resumeId}
                  nowInput={data.nowInput}
                />
              ) : (
                <p className="text-[13px] text-fg-muted">O endereço que recebe os currículos não está no anúncio. Informe abaixo ou use o site da vaga.</p>
              )
            ) : copyOnly ? (
              <CopyWay data={data} />
            ) : (
              <FormWay data={data} />
            )}
            {showTexts ? <Texts groups={data.texts} /> : null}
            <div className="border-t border-line pt-3">
              <SwitchChannel applicationId={data.applicationId} byEmail={byEmail} adEmail={data.adEmail} />
            </div>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
