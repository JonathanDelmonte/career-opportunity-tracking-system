import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChevronLeft, ExternalLink, TriangleAlert } from "lucide-react";
import { formatDate, formatDay } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { KIND_LABELS, SURVEY_MIN_ANSWERS, type DatasetKind } from "@/modules/market/datasets";
import { FOREIGNERS_CHECKED } from "@/modules/market/foreigners";
import { formatNumber } from "@/modules/market/format";
import { HOURS_PER_YEAR } from "@/modules/market/money";
import { periodLabel } from "@/modules/market/periods";
import { LANGUAGE_POINTS, MIN_COVERAGE, RIGHT_POINTS } from "@/modules/market/ranking";
import { marketReadiness } from "@/modules/market/readiness";
import { FAIR_OWN_SAMPLE, OLD_YEARS, SMALL_SAMPLE, TINY_SAMPLE } from "@/modules/market/reliability";
import { datasetStatuses, type DatasetStatus } from "@/modules/market/source-status";
import { BRAZIL_TAX } from "@/modules/market/tax";
import { ReadingState } from "@/components/market/reading-state";
import { Notice, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Fontes e método" };
export const maxDuration = 120;

const LINK = "text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg";
const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
    {children}
  </a>
);

const METHOD: { term: string; text: ReactNode }[] = [
  {
    term: "Nota do ranking",
    text: `Cada parte vai de 0 a 100, e a nota é a média delas com os pesos que você escolher. Em salário, demanda e concorrência, vale a posição do país entre os outros. Em idioma e direito de trabalho, vale a situação do perfil. O que falta sai da conta, sem virar zero. Sem salário ou sem demanda, ou com menos de ${MIN_COVERAGE * 100}% do peso coberto por dados, o país fica sem nota.`,
  },
  {
    term: "Salário que sobra",
    text: (
      <>
        É a mediana declarada na pesquisa do Stack Overflow, menos o imposto e a contribuição de uma pessoa solteira, trocada pela paridade de poder de compra. Essa taxa compara preços, e não moedas: mostra o que o dinheiro compra. No Brasil, o imposto sai das tabelas do{" "}
        <Out href={BRAZIL_TAX.urls.inss}>INSS</Out> e do <Out href={BRAZIL_TAX.urls.irpf}>Imposto de Renda</Out> de {BRAZIL_TAX.year}, com carteira assinada. Moradia, saúde e escola pesam diferente em cada cidade e não aparecem aqui.
      </>
    ),
  },
  { term: "Demanda", text: "Metade é a parte dos empregos do país que está em tecnologia, e metade é o crescimento em três anos. Os dois números vêm da OIT, com o Statistics Canada para o Canadá." },
  { term: "Concorrência", text: "É o desemprego do país, em todas as profissões. Para quem tem menos de 25 anos, vale o desemprego de jovens. Nenhuma fonte separa quem procura vaga em tecnologia em todos os países." },
  {
    term: "Idioma",
    text: `Nativo, C2 e C1 valem ${LANGUAGE_POINTS.C1} pontos; B2, ${LANGUAGE_POINTS.B2}; B1, ${LANGUAGE_POINTS.B1}; A2, ${LANGUAGE_POINTS.A2}; A1, ${LANGUAGE_POINTS.A1}. Onde o inglês não é idioma de trabalho, ele vale só na proporção das vagas em inglês que o Farol leu no país. Cidadania não conta como idioma.`,
  },
  { term: "Direito de trabalho", text: `${RIGHT_POINTS.FULL} pontos para quem pode trabalhar sem pedir nada, ${RIGHT_POINTS.CONDITIONAL} para quem pode pedir residência ou tem autorização com restrições e ${RIGHT_POINTS.NONE} para quem depende de visto. Sai da nacionalidade e das autorizações registradas no perfil.` },
  {
    term: "Confiança",
    text: `Estatística oficial começa em alta. Pesquisa com voluntários e dados de plataformas começam em média. Desce um nível com menos de ${SMALL_SAMPLE} respostas, com mais de ${OLD_YEARS} anos ou com ressalva da própria fonte, e fica baixa com menos de ${TINY_SAMPLE} respostas. Um resultado feito de vários números vale o do mais fraco.`,
  },
  { term: "Salário por ano", text: `Valor por hora vezes ${formatNumber(HOURS_PER_YEAR)} horas, e valor por mês vezes 12. Medianas da pesquisa com menos de ${SURVEY_MIN_ANSWERS} respostas não aparecem.` },
  {
    term: "Vagas que o Farol leu",
    text: `Uma foto por semana das vagas de tecnologia abertas em Remotive, Arbeitnow, Himalayas, Remote OK, Jobicy, comunidades no GitHub, Platsbanken e quadros oficiais de empresas. A mesma vaga em dois sites conta uma vez. Quatro fontes ficam de fora: a Adzuna pede licença comercial para publicar contagens, os termos do Jooble não tratam do assunto, os da ONU não permitem trabalhos derivados, e o IEL Carreiras publica quase só estágios, que mudariam o nível e a formação pedidos no Brasil. Com menos de ${FAIR_OWN_SAMPLE} vagas, a confiança é baixa.`,
  },
  {
    term: "Vistos",
    text: `Lidos um a um nas páginas oficiais de imigração em ${formatDate(new Date(`${FOREIGNERS_CHECKED}T00:00:00Z`))}. O endereço está na página de cada país. Onde a página oficial não pôde ser lida, o Farol mostra só o endereço.`,
  },
];

const MODES = { live: "Lida pelo Farol", file: "Arquivo que acompanha o Farol", own: "Conta do Farol" } as const;

function When({ s }: { s: DatasetStatus }) {
  const items = [
    { label: "Dados até", value: s.latest ? periodLabel(s.latest) : null },
    { label: "Publicação", value: s.releasedAt && s.info.mode !== "own" ? formatDate(s.releasedAt) : null },
    { label: s.info.mode === "file" ? "Arquivo de" : s.info.mode === "own" ? "Última conta" : "Última leitura", value: s.readAt ? (s.info.mode === "file" ? formatDate(s.readAt) : formatDay(s.readAt)) : "ainda não" },
    { label: "Próxima", value: s.nextReadAt && s.nextReadAt.getTime() > 0 && s.readAt ? formatDay(s.nextReadAt) : null },
    { label: "Números guardados", value: s.rows ? formatNumber(s.rows) : null },
  ];
  return (
    <dl className="flex flex-col gap-1 text-[13px]">
      {items.map((i) =>
        i.value ? (
          <div key={i.label} className="flex items-baseline justify-between gap-4">
            <dt className="text-fg-subtle">{i.label}</dt>
            <dd className="num text-right text-fg">{i.value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

function Source({ s }: { s: DatasetStatus }) {
  const { info } = s;
  const outside = !info.url.startsWith("/");
  return (
    <li id={s.key} className="grid scroll-mt-20 grid-cols-1 gap-x-8 gap-y-4 px-5 py-5 target:bg-accent/[0.04] lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="flex min-w-0 flex-col gap-2.5 text-[13px] leading-relaxed">
        <div>
          <h3 className="text-sm font-medium text-fg">{info.label}</h3>
          <p className="text-fg-subtle">
            {info.provider} · {MODES[info.mode]}
          </p>
        </div>
        <p className="text-fg-muted">{info.uses}</p>
        <p className="text-fg-muted">
          <span className="text-fg">O que não mostra:</span> {info.caveat}
        </p>
        <p className="text-xs text-fg-subtle">
          {info.attribution}.{" "}
          {outside ? (
            <>
              Licença: <Out href={info.licenseUrl}>{info.license}</Out>.
            </>
          ) : (
            `${info.license}.`
          )}
        </p>
        {s.error ? (
          <Notice tone="warning" icon={<TriangleAlert />}>
            {s.error} {s.rows ? "Os números da leitura anterior continuam valendo." : null} O Farol tenta de novo sozinho.
          </Notice>
        ) : null}
      </div>
      <div className="flex flex-col gap-3">
        <When s={s} />
        {outside ? (
          <a href={info.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1.5 self-start text-[13px] text-accent underline-offset-2 hover:underline">
            Conferir na fonte <ExternalLink className="size-3.5" aria-hidden />
          </a>
        ) : null}
      </div>
    </li>
  );
}

const KINDS: DatasetKind[] = ["official", "platform", "survey", "own"];

export default async function SourcesPage() {
  await requireUser();
  const now = new Date();
  const [readiness, statuses] = await Promise.all([marketReadiness(now), datasetStatuses(now)]);
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/inteligencia" className="inline-flex items-center gap-1 normal-case tracking-normal hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Mercado de trabalho
          </Link>
        }
        title="Fontes e método"
        description="De onde vem cada número da inteligência de mercado, de quando ele é, com que licença e o que ele não mostra."
      />
      {readiness.ready === readiness.total ? null : <ReadingState readiness={readiness} />}
      <div className="flex flex-col gap-6">
        <Panel title="Como o Farol faz as contas">
          <dl className="grid grid-cols-1 gap-x-10 gap-y-6 text-[13px] leading-relaxed lg:grid-cols-2">
            {METHOD.map((m) => (
              <div key={m.term}>
                <dt className="font-medium text-fg">{m.term}</dt>
                <dd className="mt-1 text-fg-muted">{m.text}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        {KINDS.map((kind) => {
          const items = statuses.filter((s) => s.info.kind === kind);
          return (
            <Panel key={kind} title={KIND_LABELS[kind]} description={items.length > 1 ? `${items.length} fontes` : undefined} bodyClassName="p-0">
              <ul className="divide-y divide-line">
                {items.map((s) => (
                  <Source key={s.key} s={s} />
                ))}
              </ul>
            </Panel>
          );
        })}
      </div>
    </>
  );
}
