"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, IdCard, Languages, Loader2, Plus, SearchX, Sparkles, TextSearch, TriangleAlert, UsersRound, type LucideIcon } from "lucide-react";
import { callAction } from "@/lib/call-action";
import { pluralize } from "@/lib/utils";
import { COLLECTIONS } from "@/modules/profiles/fields";
import { samePerson } from "@/modules/profiles/naming";
import { applyResumeImportAction, type ImportReviewData } from "@/modules/resumes/import/actions";
import type { ImportKind } from "@/modules/resumes/import/items";
import { ActionBar } from "@/components/ui/action-bar";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { FileTile } from "@/components/ui/file-tile";
import { EmptyState, Notice } from "@/components/ui/layout";
import { LeaveConfirm, useLeaveGuard } from "@/components/ui/leave-guard";
import { KIND_ICON } from "@/components/profiles/sections";
import type { Added } from "./import-done";
import { ImportItemDrawer, ImportPersonalDrawer } from "./import-drawers";
import { ImportCard, ImportKnown, ImportPersonalRows, ImportSkills, type Draft, type PersonalDraft } from "./import-items";

const ORDER: ImportKind[] = ["experience", "education", "project", "certification", "skill", "language"];

/** Título ao lado dos itens quando há largura, e acima deles no celular. */
function Section({ icon: Icon, title, count, action, children }: { icon: LucideIcon; title: string; count: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid grid-cols-1 gap-x-8 gap-y-3 @4xl:grid-cols-[220px_minmax(0,1fr)]">
      <div className="flex items-center gap-3 @4xl:sticky @4xl:top-6 @4xl:self-start">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-fg-muted" aria-hidden>
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-fg">{title}</h3>
          <p className="num flex flex-wrap items-center gap-x-2 text-[13px] text-fg-subtle">
            {count}
            {action}
          </p>
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** A área de toque passa do texto, sem afastar as linhas. */
const TextButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="relative rounded text-accent underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline">
    {children}
  </button>
);

/** Tudo o que foi lido, para a pessoa escolher, corrigir e só então adicionar ao perfil. */
export function ImportReview({
  data,
  active,
  rereading,
  rereadError,
  onReread,
  onDone,
  onRestart,
}: {
  data: ImportReviewData;
  /** Falso quando a tela final está no lugar dela. */
  active: boolean;
  /** Lendo o mesmo arquivo outra vez, depois de uma falha da IA. */
  rereading: boolean;
  rereadError: string | null;
  onReread: () => void;
  onDone: (added: Added, left: number) => void;
  onRestart: () => void;
}) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const [drafts, setDrafts] = useState<Draft[]>(() => data.items.map((i) => ({ ...i, selected: !i.duplicate && !i.errors })));
  const [personal, setPersonal] = useState<PersonalDraft[]>(() => data.personal.map((p) => ({ ...p, selected: !p.current })));
  const [added, setAdded] = useState<Added>({});
  const [editing, setEditing] = useState<Draft | "personal" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [touched, setTouched] = useState(false);
  /** Para onde a pessoa tentou ir com a revisão pela metade. Vazio: trocar de arquivo. */
  const [leaving, setLeaving] = useState<string | null>(null);
  useLeaveGuard(active && touched, setLeaving);

  // Ao chegar aqui (ou voltar da tela final), a página começa do alto e o leitor de tela lê o título.
  useEffect(() => {
    if (!active) return;
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [active]);

  const change = (keys: readonly string[], patch: Partial<Draft>) => {
    setTouched(true);
    setDrafts((ds) => ds.map((d) => (keys.includes(d.key) ? { ...d, ...patch } : d)));
  };
  const toggle = (d: Draft) => change([d.key], { selected: !d.selected, failure: undefined });

  const chosen = drafts.filter((d) => d.selected);
  const fields = personal.filter((p) => p.selected);
  const total = chosen.length + fields.length;
  const fresh = drafts.filter((d) => !d.duplicate);
  const known = drafts.filter((d) => d.duplicate);
  const left = fresh.length + personal.length;
  const blocked = fresh.filter((d) => d.errors);
  const addedBefore = Object.values(added).some(Boolean);

  const save = () =>
    startSaving(async () => {
      const fd = new FormData();
      fd.set(
        "payload",
        JSON.stringify({
          profileId: data.profileId,
          personal: Object.fromEntries(fields.map((p) => [p.field, p.value])),
          items: chosen.map(({ key, kind, data }) => ({ key, kind, data })),
        }),
      );
      const state = await callAction(() => applyResumeImportAction(undefined, fd));
      const result = state.data;
      setError(state.ok ? null : (state.message ?? null));
      if (!result) return;

      const gone = new Set(result.applied);
      const sum: Added = { ...added };
      if (result.personalApplied.length) sum.personal = (sum.personal ?? 0) + result.personalApplied.length;
      for (const d of chosen) if (gone.has(d.key)) sum[d.kind] = (sum[d.kind] ?? 0) + 1;
      setAdded(sum);
      setDrafts(
        drafts
          .filter((d) => !gone.has(d.key))
          .map((d) => {
            const refused = result.failed.find((f) => f.key === d.key);
            return refused ? { ...d, selected: false, errors: refused.fieldErrors, failure: refused.message } : d;
          }),
      );
      setPersonal(
        personal
          .filter((p) => !result.personalApplied.includes(p.field))
          .map((p) => ({ ...p, error: p.selected ? result.personalError?.fieldErrors?.[p.field]?.[0] : undefined })),
      );
      setTouched(!state.ok);
      if (state.ok) onDone(sum, left - gone.size - result.personalApplied.length);
    });

  const [title, detail] = addedBefore
    ? [left ? `${pluralize(left, "informação ficou", "informações ficaram")} de fora` : "Nada ficou de fora", left ? "Marque o que quiser adicionar agora." : "Tudo o que é novo já está no perfil."]
    : left
      ? [
          `Encontramos ${known.length ? pluralize(left, "informação nova", "informações novas") : pluralize(left, "informação", "informações")}`,
          "Confira, corrija e tire o que não quiser. Nada entrou no perfil ainda.",
        ]
      : known.length
        ? ["Nada de novo neste arquivo", "Tudo o que ele tem já está no perfil."]
        : ["Não deu para separar as informações", "O texto foi lido, mas o Farol não reconheceu as partes do currículo."];
  const owner = data.personal.find((p) => p.field === "fullName");
  return (
    <div className="flex flex-col gap-6">
      <div className="surface flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
        <FileTile name={data.fileName} />
        <div className="min-w-0 flex-1 basis-56">
          <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold leading-snug tracking-tight text-fg outline-none">
            {title}
          </h2>
          <p className="mt-0.5 text-sm leading-snug text-fg-muted">{detail}</p>
          <p className="num mt-1.5 break-words text-[13px] text-fg-subtle">
            {[data.fileName, data.pages ? pluralize(data.pages, "página", "páginas") : null, data.stored ? "guardado em Documentos" : null, data.reader.model ? `lido com IA (${data.reader.model})` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex gap-2">
          {!left && (known.length || addedBefore) ? <ButtonLink href={`/perfis/${data.profileId}`}>Ver o perfil</ButtonLink> : null}
          <Button onClick={() => (touched ? setLeaving("") : onRestart())}>Trocar arquivo</Button>
        </div>
      </div>

      <div className="flex flex-col gap-3 empty:hidden">
        {owner?.current && !samePerson(owner.value, owner.current) ? (
          <Notice tone="warning" icon={<UsersRound />}>
            Este currículo parece ser de <strong className="font-medium text-fg">{owner.value}</strong>, mas vai para o perfil de{" "}
            <strong className="font-medium text-fg">{owner.current}</strong>.
          </Notice>
        ) : null}
        {data.reader.problem ? (
          <Notice tone="warning" icon={<Sparkles />} title="A IA não conseguiu ler este arquivo">
            <p>O que está abaixo veio da leitura simples do Farol. {data.reader.problem}</p>
            {rereadError ? <p className="mt-1 text-danger">{rereadError}</p> : null}
            {data.reader.canRetry && !touched && !addedBefore ? (
              <Button size="sm" className="mt-2" disabled={rereading} onClick={onReread}>
                {rereading ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {rereading ? "A IA está lendo…" : "Tentar de novo com a IA"}
              </Button>
            ) : null}
          </Notice>
        ) : null}
        {data.warnings.map((w) => (
          <Notice key={w} tone="warning" icon={<TriangleAlert />}>
            {w}
          </Notice>
        ))}
        {data.foreignLanguage && left ? (
          <Notice icon={<Languages />}>O arquivo está em {data.foreignLanguage}. Os textos entram como estão, e dá para traduzir depois, em cada item do perfil.</Notice>
        ) : null}
      </div>
      {left || known.length || addedBefore ? null : (
        <div className="surface">
          <EmptyState
            icon={<SearchX />}
            title="Tente outro arquivo"
            description="Um PDF salvo do editor de texto ou o arquivo do Word costuma funcionar melhor. Se preferir, preencha o perfil à mão."
            action={
              <ButtonLink href={`/perfis/${data.profileId}`} variant="accent">
                Preencher o perfil
              </ButtonLink>
            }
          />
        </div>
      )}

      {left ? (
        <div className="@container">
          <div className="flex flex-col gap-9">
            {personal.length ? (
              <Section icon={IdCard} title="Dados pessoais" count={`${fields.length} de ${personal.length}`} action={<TextButton onClick={() => setEditing("personal")}>Editar</TextButton>}>
                <ImportPersonalRows
                  rows={personal}
                  onToggle={(field) => {
                    setTouched(true);
                    setPersonal((rows) => rows.map((r) => (r.field === field ? { ...r, selected: !r.selected, error: undefined } : r)));
                  }}
                />
              </Section>
            ) : null}
            {ORDER.map((kind) => {
              const items = fresh.filter((d) => d.kind === kind);
              if (!items.length) return null;
              const open = items.filter((d) => !d.errors);
              const all = open.every((d) => d.selected);
              // As competências são muitas e curtas: viram botões. O que tem problema aparece em cartão, como o resto.
              const chips = kind === "skill" ? open.filter((d) => !d.failure) : [];
              const cards = items.filter((d) => !chips.includes(d));
              return (
                <Section
                  key={kind}
                  icon={KIND_ICON[kind]}
                  title={COLLECTIONS[kind].title}
                  count={`${items.filter((d) => d.selected).length} de ${items.length}`}
                  action={
                    open.length > 1 ? (
                      <TextButton
                        onClick={() =>
                          change(
                            open.map((d) => d.key),
                            { selected: !all },
                          )
                        }
                      >
                        {all ? "Desmarcar todos" : "Marcar todos"}
                      </TextButton>
                    ) : null
                  }
                >
                  <div className="flex flex-col gap-3">
                    {chips.length ? <ImportSkills drafts={chips} onToggle={toggle} /> : null}
                    {cards.length ? (
                      <ul className={kind === "language" ? "grid gap-3 @2xl:grid-cols-2" : "flex flex-col gap-3"}>
                        {cards.map((d) => (
                          <ImportCard key={d.key} draft={d} onToggle={() => toggle(d)} onEdit={() => setEditing(d)} />
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </Section>
              );
            })}
          </div>
        </div>
      ) : null}

      {known.length ? (
        <Disclosure icon={<CheckCheck />} title="Já estavam no perfil" summary={`${pluralize(known.length, "item", "itens")} do arquivo, para não repetir`}>
          <ImportKnown drafts={known} onInclude={(d) => change([d.key], { duplicate: false, selected: !d.errors })} />
        </Disclosure>
      ) : null}
      {data.unclassified.length ? (
        <Disclosure
          icon={<TextSearch />}
          title="O que ficou de fora"
          summary={`${pluralize(data.unclassified.length, "trecho que o Farol não soube", "trechos que o Farol não soube")} onde colocar`}
          open={!left && !known.length}
        >
          <p className="whitespace-pre-line break-words text-sm leading-relaxed text-fg-muted">{data.unclassified.join("\n")}</p>
        </Disclosure>
      ) : null}

      {left || leaving !== null ? (
        <ActionBar tone={leaving !== null ? "warning" : error ? "danger" : total ? "accent" : "idle"}>
          {leaving !== null ? (
            <LeaveConfirm
              title={leaving ? "Sair sem adicionar?" : "Trocar de arquivo?"}
              detail="O que você conferiu aqui vai se perder."
              leaveLabel={leaving ? "Sair" : "Trocar"}
              onLeave={() => {
                setTouched(false);
                setLeaving(null);
                if (leaving) router.push(leaving);
                else onRestart();
              }}
              onStay={() => setLeaving(null)}
            />
          ) : (
            <>
              <div role="status" aria-live="polite" className="min-w-0 flex-1 text-sm text-fg-muted">
                {error ? <p className="text-danger">{error}</p> : null}
                <p className="flex flex-wrap gap-x-4">
                  <span className={total ? "num font-medium text-fg" : undefined}>{total ? pluralize(total, "selecionada", "selecionadas") : "Nada selecionado"}</span>
                  {blocked.length ? (
                    <button type="button" onClick={() => setEditing(blocked[0]!)} className="num text-warning underline-offset-2 hover:underline">
                      {blocked.length} para completar
                    </button>
                  ) : null}
                </p>
              </div>
              {!total && addedBefore ? (
                <Button variant="accent" onClick={() => onDone(added, left)}>
                  Concluir
                </Button>
              ) : (
                <button type="button" disabled={!total || saving} onClick={save} className={buttonClass("accent", "md", "shrink-0")}>
                  {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
                  {saving ? "Adicionando…" : "Adicionar ao perfil"}
                </button>
              )}
            </>
          )}
        </ActionBar>
      ) : null}

      {editing === "personal" ? (
        <ImportPersonalDrawer
          rows={personal}
          onClose={() => setEditing(null)}
          onSave={(values) => {
            setEditing(null);
            setTouched(true);
            setPersonal((rows) =>
              rows.flatMap((r) => {
                const value = values[r.field] ?? r.value;
                return value ? [{ ...r, value, error: undefined, selected: r.selected || value !== r.value }] : [];
              }),
            );
          }}
        />
      ) : editing ? (
        <ImportItemDrawer
          key={editing.key}
          draft={editing}
          skills={data.skills}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            setEditing(null);
            change([editing.key], { data: next, errors: undefined, failure: undefined, notes: [], selected: true });
          }}
        />
      ) : null}
    </div>
  );
}
