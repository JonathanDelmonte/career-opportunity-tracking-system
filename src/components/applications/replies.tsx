"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import Link from "@/components/ui/link";
import { CheckCheck, ClipboardPaste, ExternalLink, Loader2, MailOpen, MailQuestion, ShieldAlert, Trash2 } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { toLocalInput } from "@/lib/timezone";
import { isAfterSending, isPreparing, STAGE_LABELS, type Stage } from "@/modules/applications/stages";
import { confirmReceiptsAction, confirmReplyAction, dismissReplyAction, eraseReplyAction, pasteReplyAction } from "@/modules/replies/actions";
import { EVIDENCE_LABELS, PASTED_MAX, REPLIES_PAGE, REPLY_INFO, REPLY_STAGES, replyCountLabel, SOURCE_LABELS, suggestedStage, WARNINGS } from "@/modules/replies/catalog";
import type { ReplyTarget, ReplyView } from "@/modules/replies/service";
import type { FormState } from "@/lib/forms";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { Notice, Panel } from "@/components/ui/layout";

/** E-mails das empresas: a lista do que espera conferência, a conferência de cada um e as mensagens guardadas. */

interface Shared {
  profileId: string;
  /** Candidaturas do perfil, para escolher ou corrigir a que a mensagem responde. */
  targets: ReplyTarget[];
  timeZone: string;
  now: Date;
}

/** Envia sem o React limpar os campos: se algo falhar, o que a pessoa escolheu continua na tela. */
const submitWith = (action: (fd: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  startTransition(() => action(fd));
};

const jobName = (a: ReplyTarget) => (a.company ? `${a.title} · ${a.company}` : a.title);
const subjectOf = (r: ReplyView) => r.content?.subject || (r.content?.excerpt ? r.content.excerpt.split("\n")[0]! : "Sem assunto");
const senderOf = (r: ReplyView) => r.content?.fromName || r.content?.fromAddress || (r.source === "pasted" ? "Remetente não informado" : "Remetente desconhecido");

function ReplyRow({ reply, now, showJob, onOpen }: { reply: ReplyView; now: Date; showJob: boolean; onOpen: () => void }) {
  const { label, tone } = REPLY_INFO[reply.kind];
  const pending = reply.status === "PENDING";
  return (
    <li className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5">
          <Badge tone={tone}>{label}</Badge>
          {reply.warnings.length ? <Badge tone="danger">Desconfie</Badge> : null}
          <span className="text-xs text-fg-subtle">
            {formatRelative(reply.receivedAt, now)} · {SOURCE_LABELS[reply.source]}
          </span>
        </p>
        <p className="mt-1.5 line-clamp-2 break-words text-[13px] font-medium leading-snug text-fg">{subjectOf(reply)}</p>
        <p className="mt-0.5 break-words text-xs leading-relaxed text-fg-subtle">
          {senderOf(reply)}
          {showJob ? <> · {reply.application ? <span className="text-fg-muted">{jobName(reply.application)}</span> : <span className="text-warning">falta dizer de qual vaga é</span>}</> : null}
        </p>
      </div>
      <Button size="sm" variant={pending ? "secondary" : "ghost"} className="self-start sm:self-center" onClick={onOpen} aria-label={`${pending ? "Conferir" : "Ler"}: ${subjectOf(reply)}`}>
        {pending ? "Conferir" : "Ler"}
      </Button>
    </li>
  );
}

/** Quem enviou, o trecho guardado e por que o Farol achou que é desta candidatura. */
function Message({ reply, timeZone }: { reply: ReplyView; timeZone: string }) {
  const { content, source, evidence, warnings } = reply;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border border-line-strong bg-ink-850 px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 text-[13px] leading-snug">
            <p className="break-words text-fg">{senderOf(reply)}</p>
            <p className="mt-0.5 break-words text-xs text-fg-subtle">
              {content?.fromName && content.fromAddress ? `${content.fromAddress} · ` : ""}
              {formatDateTime(reply.receivedAt, "pt-BR", timeZone)}
            </p>
          </div>
          {content?.url ? (
            <a href={content.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "sm", "-mr-2 -mt-1 shrink-0")}>
              Abrir no {SOURCE_LABELS[source]} <ExternalLink aria-hidden />
            </a>
          ) : null}
        </div>
        <p className="whitespace-pre-line break-words border-t border-line pt-3 text-[13px] leading-relaxed text-fg-muted">{content ? content.excerpt || "A mensagem não tem texto." : "Não foi possível ler esta mensagem."}</p>
      </div>
      {warnings.length ? (
        <Notice tone="danger" icon={<ShieldAlert />} title="Há motivo para desconfiar desta mensagem">
          <ul className="list-disc space-y-0.5 pl-4">
            {warnings.map((w) => (
              <li key={w}>{WARNINGS[w]}</li>
            ))}
          </ul>
          <p className="mt-1.5">Antes de responder, pagar ou mandar documentos, confirme pelo site da empresa.</p>
        </Notice>
      ) : null}
      {evidence.length ? (
        <p className="text-[13px] leading-relaxed text-fg-subtle">
          <span className="text-fg-muted">Por que o Farol ligou a esta vaga:</span> {evidence.map((e) => EVIDENCE_LABELS[e]).join("; ")}.
        </p>
      ) : null}
    </div>
  );
}

function ConfirmFields({ reply, targets, timeZone, now, state }: Pick<Shared, "targets" | "timeZone" | "now"> & { reply: ReplyView; state: FormState }) {
  const e = (name: string) => errorsFor(state, name);
  const recognized = reply.candidates.length ? reply.candidates : reply.application ? [reply.application] : [];
  const others = targets.filter((t) => !recognized.some((r) => r.id === t.id));
  const all = [...recognized, ...others];
  const [applicationId, setApplicationId] = useState(reply.application?.id ?? "");
  const target = all.find((a) => a.id === applicationId);
  // Enquanto a pessoa não escolhe a etapa, a sugestão acompanha a candidatura escolhida.
  const [chosen, setChosen] = useState<string | null>(null);
  const stage = chosen ?? (target && suggestedStage(reply.kind, target.stage)) ?? "";
  const upcoming = reply.interviewAt && reply.interviewAt > now ? reply.interviewAt : null;
  const [interview, setInterview] = useState(upcoming !== null);
  const option = (a: ReplyTarget) => (
    <option key={a.id} value={a.id}>
      {jobName(a)}
    </option>
  );
  return (
    <>
      <Field label="Candidatura" htmlFor="reply-application" required error={e("applicationId")}>
        <Select
          id="reply-application"
          name="applicationId"
          value={applicationId}
          onChange={(ev) => {
            setApplicationId(ev.target.value);
            setChosen(null);
          }}
        >
          <option value="" disabled>
            Escolha a candidatura
          </option>
          {recognized.length && others.length ? (
            <>
              <optgroup label={recognized.length > 1 ? "Mais prováveis" : "Reconhecida"}>{recognized.map(option)}</optgroup>
              <optgroup label="Outras">{others.map(option)}</optgroup>
            </>
          ) : (
            all.map(option)
          )}
        </Select>
      </Field>
      {target ? (
        <Field label="Etapa" htmlFor="reply-stage" hint={stage ? `Hoje está em “${STAGE_LABELS[target.stage]}”.` : undefined}>
          <Select id="reply-stage" name="stage" value={stage} onChange={(ev) => setChosen(ev.target.value)}>
            <option value="">Manter em “{STAGE_LABELS[target.stage]}”</option>
            {REPLY_STAGES.filter((s) => s !== target.stage).map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {target && isPreparing(target.stage) && stage && isAfterSending(stage as Stage) ? (
        <Field label="Quando você se candidatou?" htmlFor="reply-sent" error={e("sentAt")} hint="Aqui, esta candidatura ainda não tinha saído. Sem preencher, vale a data desta mensagem.">
          <Input id="reply-sent" name="sentAt" type="datetime-local" max={toLocalInput(now, timeZone)} />
        </Field>
      ) : null}
      {reply.kind === "interview" || stage === "INTERVIEW" ? (
        <div className="flex flex-col gap-4 rounded-xl border border-line-strong px-4 py-3.5">
          <Switch
            name="interview"
            label="Marcar a entrevista na agenda"
            help={upcoming ? "Confira a data e a hora, que o Farol leu do texto." : reply.interviewAt ? "A data que está no texto já passou." : "O Farol não achou a data no texto."}
            checked={interview}
            onChange={setInterview}
          />
          {interview ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Data e hora" htmlFor="reply-when" required error={e("when")}>
                <Input id="reply-when" name="when" type="datetime-local" min={toLocalInput(now, timeZone)} defaultValue={upcoming ? toLocalInput(upcoming, timeZone) : ""} />
              </Field>
              <Field label="Local ou link" htmlFor="reply-place">
                <Input id="reply-place" name="place" maxLength={300} placeholder="Endereço ou link da chamada" defaultValue={reply.content?.call ?? ""} />
              </Field>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Uma mensagem aberta: conferir, se ainda espera; ler ou apagar, se já foi conferida. */
function ReplyDrawer({ reply, profileId, targets, timeZone, now, onDone, onClose }: Shared & { reply: ReplyView; onDone: (result: FormState) => void; onClose: () => void }) {
  const closing = (action: (prev: FormState, fd: FormData) => Promise<FormState>) => async (prev: FormState, fd: FormData) => {
    const result = await action(prev, fd);
    if (result?.ok) onDone(result);
    return result;
  };
  const [state, confirm, confirming] = useActionState(closing(confirmReplyAction), undefined);
  const pending = reply.status === "PENDING";
  const [dropped, drop] = useActionState(closing(pending ? dismissReplyAction : eraseReplyAction), undefined);
  return (
    <Drawer title={subjectOf(reply)} description={REPLY_INFO[reply.kind].label} icon={pending ? <MailQuestion /> : <MailOpen />} onClose={onClose}>
      <div className="scrollbar-thin flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-5 sm:px-6">
        <Message reply={reply} timeZone={timeZone} />
        {pending ? (
          <form id="reply-confirm" onSubmit={submitWith(confirm)} noValidate className="flex flex-col gap-5 border-t border-line pt-5">
            <input type="hidden" name="_replyId" value={reply.id} />
            <input type="hidden" name="_profileId" value={profileId} />
            <ConfirmFields reply={reply} targets={targets} timeZone={timeZone} now={now} state={state} />
            <FormMessage state={state} />
          </form>
        ) : null}
        <form action={drop} className="flex flex-col items-start gap-2 border-t border-line pt-5">
          <input type="hidden" name="_replyId" value={reply.id} />
          <ConfirmSubmit icon={<Trash2 aria-hidden />} variant="secondary" confirmLabel={pending ? "Confirmar: descartar" : "Confirmar: apagar"}>
            {pending ? "Não é de uma candidatura" : "Apagar do Farol"}
          </ConfirmSubmit>
          <p className="text-xs leading-relaxed text-fg-subtle">
            {pending ? "O texto é apagado do Farol e a mensagem não aparece de novo." : "A etapa e o histórico não mudam."}
            {reply.source === "pasted" ? "" : ` O e-mail continua no seu ${SOURCE_LABELS[reply.source]}.`}
          </p>
          <FormMessage state={dropped} />
        </form>
      </div>
      {pending ? (
        <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">
          <DrawerCancel />
          <button type="submit" form="reply-confirm" disabled={confirming} className={buttonClass("accent", "md", "max-sm:flex-1")}>
            {confirming ? <Loader2 className="animate-spin" aria-hidden /> : null} Confirmar
          </button>
        </footer>
      ) : null}
    </Drawer>
  );
}

const SHOWN = 3;

/** O que espera a pessoa. Some quando não há nada, mas o resultado da última conferência continua à vista. */
export function PendingReplies({ replies, total, receipts = 0, single = false, ...shared }: Shared & { replies: ReplyView[]; total: number; receipts?: number; /** Na página de uma candidatura: não repete qual é a vaga. */ single?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [done, setDone] = useState<FormState>();
  const [all, setAll] = useState(false);
  const [bulk, confirmAll] = useActionState(async (prev: FormState, fd: FormData) => {
    const result = await confirmReceiptsAction(prev, fd);
    setDone(result);
    return result;
  }, undefined);
  const open = replies.find((r) => r.id === openId);
  const message = done ?? bulk;
  if (!replies.length) return message?.message ? <FormMessage state={message} /> : null;
  return (
    <div className="flex flex-col gap-3">
      {message?.message ? <FormMessage state={message} /> : null}
      <Panel
        title={replyCountLabel(total)}
        description="Nada muda na candidatura até você confirmar."
        actions={
          receipts > 1 ? (
            <form action={confirmAll}>
              <input type="hidden" name="_profileId" value={shared.profileId} />
              <SubmitButton size="sm" variant="secondary" pendingLabel="Confirmando…">
                <CheckCheck aria-hidden /> Confirmar {receipts} recebimentos
              </SubmitButton>
            </form>
          ) : undefined
        }
        className="border-accent/25"
        bodyClassName=""
      >
        <ul className="divide-y divide-line">
          {(all ? replies : replies.slice(0, SHOWN)).map((r) => (
            <ReplyRow
              key={r.id}
              reply={r}
              now={shared.now}
              showJob={!single}
              onOpen={() => {
                setDone(undefined);
                setOpenId(r.id);
              }}
            />
          ))}
        </ul>
        {replies.length > SHOWN ? (
          <div className="flex flex-wrap items-center gap-x-3 border-t border-line px-2 py-2">
            <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
              {all ? "Mostrar menos" : `Ver mais ${replies.length - SHOWN}`}
            </Button>
            {all && total > replies.length ? <span className="text-xs text-fg-subtle">As outras {total - replies.length} aparecem quando você conferir estas.</span> : null}
          </div>
        ) : null}
      </Panel>
      {open ? (
        <ReplyDrawer
          key={open.id}
          {...shared}
          reply={open}
          onDone={(result) => {
            setOpenId(null);
            setDone(result);
          }}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </div>
  );
}

function PasteDrawer({ applicationId, profileId, nowInput, onDone, onClose }: { applicationId: string; profileId: string; nowInput: string; onDone: (id: string) => void; onClose: () => void }) {
  const [state, paste, pasting] = useActionState(async (prev: FormState<{ id: string }>, fd: FormData) => {
    const result = await pasteReplyAction(prev, fd);
    if (result?.ok && result.data) onDone(result.data.id);
    return result;
  }, undefined);
  return (
    <Drawer title="Colar um e-mail" description="O Farol lê o texto, sugere a etapa e espera você confirmar." icon={<ClipboardPaste />} onClose={onClose}>
      <form id="reply-paste" onSubmit={submitWith(paste)} noValidate className="scrollbar-thin flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6">
        <input type="hidden" name="_applicationId" value={applicationId} />
        <input type="hidden" name="_profileId" value={profileId} />
        <Field label="E-mail da empresa" htmlFor="paste-text" required hint="Com o remetente e o assunto no começo, o Farol também confere se a mensagem veio mesmo da empresa.">
          <Textarea id="paste-text" name="text" rows={12} maxLength={PASTED_MAX} placeholder={"De: Nome <pessoa@empresa.com>\nAssunto: Sua candidatura\n\nTexto da mensagem"} />
        </Field>
        <Field label="Quando ele chegou" htmlFor="paste-when" error={errorsFor(state, "receivedAt")}>
          <Input id="paste-when" name="receivedAt" type="datetime-local" max={nowInput} defaultValue={nowInput} />
        </Field>
        <FormMessage state={state} />
      </form>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">
        <DrawerCancel />
        <button type="submit" form="reply-paste" disabled={pasting} className={buttonClass("accent", "md", "max-sm:flex-1")}>
          {pasting ? <Loader2 className="animate-spin" aria-hidden /> : null} Ler o e-mail
        </button>
      </footer>
    </Drawer>
  );
}

/** Mensagens guardadas numa candidatura, e o botão para colar uma que chegou por fora. */
export function CompanyReplies({ applicationId, replies, connected, nowInput, ...shared }: Shared & { applicationId: string; replies: ReplyView[]; /** Alguma caixa de e-mail está ligada a este perfil. */ connected: boolean; nowInput: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [done, setDone] = useState<FormState>();
  const kept = replies.filter((r) => r.status === "CONFIRMED");
  const open = replies.find((r) => r.id === openId);
  return (
    <Panel
      title="E-mails da empresa"
      actions={
        <Button
          size="sm"
          variant="ghost"
          className="-my-1.5 -mr-2"
          onClick={() => {
            setDone(undefined);
            setPasting(true);
          }}
        >
          <ClipboardPaste aria-hidden /> Colar um e-mail
        </Button>
      }
      bodyClassName=""
    >
      {done?.message ? (
        <div className="px-5 pt-4">
          <FormMessage state={done} />
        </div>
      ) : null}
      {kept.length ? (
        <ul className="divide-y divide-line">
          {kept.map((r) => (
            <ReplyRow
              key={r.id}
              reply={r}
              now={shared.now}
              showJob={false}
              onOpen={() => {
                setDone(undefined);
                setOpenId(r.id);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-[13px] leading-relaxed text-fg-subtle">
          {connected ? (
            "Quando a empresa responder, a mensagem aparece aqui para você conferir. Se a resposta chegou por outro lugar, cole o texto."
          ) : (
            <>
              A empresa respondeu? Cole o e-mail, e o Farol sugere a etapa e a data da entrevista. Para ele reconhecer as respostas sozinho,{" "}
              <Link href={REPLIES_PAGE} className="text-accent hover:underline">
                ligue o seu e-mail
              </Link>
              .
            </>
          )}
        </p>
      )}
      {pasting ? (
        <PasteDrawer
          applicationId={applicationId}
          profileId={shared.profileId}
          nowInput={nowInput}
          onDone={(id) => {
            setPasting(false);
            setOpenId(id);
          }}
          onClose={() => setPasting(false)}
        />
      ) : null}
      {open ? (
        <ReplyDrawer
          key={open.id}
          {...shared}
          reply={open}
          onDone={(result) => {
            setOpenId(null);
            setDone(result);
          }}
          onClose={() => setOpenId(null)}
        />
      ) : null}
    </Panel>
  );
}
