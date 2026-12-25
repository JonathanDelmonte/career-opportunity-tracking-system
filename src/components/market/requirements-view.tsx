import Link from "@/components/ui/link";
import { formatNumber, formatPercent } from "@/modules/market/format";
import { occupationBySlug, occupationInText } from "@/modules/market/occupations";
import type { RequirementsView as Requirements, ShareRow } from "@/modules/market/views";
import { MIN_SAMPLE } from "@/modules/market/vacancies";
import { Bar } from "@/components/ui/bar";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, Panel } from "@/components/ui/layout";
import { ParamSelect } from "./param-select";
import { SourceLine } from "./parts";

function Shares({ rows, scale = 100 }: { rows: ShareRow[]; scale?: number }) {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-1.5">
          <p className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="text-fg">{r.label}</span>
            <span className="num text-fg">{formatPercent(r.fact.value, r.fact.value < 10 ? 1 : 0)}</span>
          </p>
          <Bar value={r.fact.value} max={scale} label={`${r.label}: ${formatPercent(r.fact.value)}`} />
        </li>
      ))}
    </ul>
  );
}

/** O que as vagas lidas pelo Farol pedem: formação, idioma, nível, modalidade e quem mais contrata. */
export function RequirementsView({ view, occupation, now }: { view: Requirements; occupation: string; now: Date }) {
  const { shares, open } = view;
  const known = occupationBySlug(occupation);
  const total = open?.value ?? 0;
  if (!view.occupations.some((o) => o.count))
    return (
      <div className="surface">
        <EmptyState
          title="Ainda não há vagas de tecnologia lidas"
          description="Este quadro usa as vagas que as suas operações de busca encontram. Com uma operação de tecnologia ativa, os números aparecem em até três dias."
          action={
            <Link href="/operacoes/nova" className={buttonClass("accent", "md")}>
              Criar operação
            </Link>
          }
        />
      </div>
    );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-[13px] leading-relaxed text-fg-muted">
          {known ? (
            <>
              <span className="num font-medium text-fg">{formatNumber(total)}</span> {total === 1 ? "vaga aberta" : "vagas abertas"} em {occupationInText(known)}.
            </>
          ) : (
            <>
              <span className="num font-medium text-fg">{formatNumber(total)}</span> vagas de tecnologia abertas nas fontes que o Farol lê.
            </>
          )}{" "}
          É uma amostra, não o mercado inteiro: pesa para vagas em inglês e para as empresas que publicam nessas fontes.
        </p>
        <ParamSelect
          label="Profissão"
          param="profissao"
          value={occupation}
          base="/inteligencia?ver=requisitos"
          options={[{ value: "", label: "Todas as profissões" }, ...view.occupations.map((o) => ({ value: o.slug, label: o.enough ? o.label : `${o.label} (${o.count})` }))]}
          className="sm:w-64"
        />
      </div>

      {shares ? (
        <>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Panel title="Formação" description="O que o anúncio diz sobre diploma.">
              <Shares rows={shares.education} />
            </Panel>
            <Panel title="Idiomas exigidos" description="Idiomas que o anúncio pede para a pessoa falar.">
              {shares.languages.length ? <Shares rows={shares.languages} /> : <p className="text-[13px] text-fg-subtle">Nenhum anúncio exige um idioma.</p>}
            </Panel>
            <Panel title="Nível" description="Pelo título e pelo texto do anúncio.">
              <Shares rows={shares.seniority} />
            </Panel>
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Panel title="Tecnologias pedidas" description="Citadas no título, nas etiquetas ou no texto.">
              <Shares rows={shares.technologies} scale={Math.max(...shares.technologies.map((t) => t.fact.value), 1)} />
            </Panel>
            <div className="flex flex-col gap-6">
              <Panel title="Modalidade" description="Muitos anúncios não dizem se a vaga é presencial.">
                <Shares rows={shares.modes} />
              </Panel>
              <Panel title="Para quem mora no Brasil ou precisa de visto">
                <dl className="flex flex-col gap-3 text-[13px]">
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-fg-muted">Remotas que aceitam quem mora no Brasil</dt>
                    <dd className="num text-fg">{formatPercent(shares.fromBrazil?.value ?? 0)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-fg-muted">Oferecem patrocínio de visto</dt>
                    <dd className="num text-fg">{formatPercent(shares.visa?.value ?? 0)}</dd>
                  </div>
                </dl>
              </Panel>
              {known ? null : (
                <Panel title="Quem mais contrata" description="Empresas com mais vagas de tecnologia abertas.">
                  <ul className="flex flex-col divide-y divide-line">
                    {view.companies.map((c) => (
                      <li key={c.segment} className="flex items-baseline justify-between gap-4 py-2 text-[13px] first:pt-0 last:pb-0">
                        <span className="min-w-0 truncate text-fg">{c.segment}</span>
                        <span className="num shrink-0 text-fg-muted">
                          {formatNumber(c.value)} {c.value === 1 ? "vaga" : "vagas"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          </div>
          <SourceLine facts={[...shares.education, ...shares.technologies].map((r) => r.fact)} now={now} note="A soma pode passar de 100% onde um anúncio cita mais de um item." />
        </>
      ) : (
        <div className="surface">
          <EmptyState title="Poucas vagas para calcular" description={`Com menos de ${MIN_SAMPLE} vagas, um percentual diria mais sobre a sorte do que sobre o mercado. Escolha outra profissão ou veja todas juntas.`} />
        </div>
      )}
    </div>
  );
}
