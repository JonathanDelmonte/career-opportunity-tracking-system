import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { BookOpenCheck } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { formatCount, formatFact, formatNumber } from "@/modules/market/format";
import { OCCUPATION_ORDERS, occupationList, type OccupationOrder, type OccupationRow } from "@/modules/market/occupation-views";
import { one, type SearchParams } from "@/modules/market/params";
import { marketReadiness } from "@/modules/market/readiness";
import type { Fact } from "@/modules/market/types";
import { Change, LinkTabs, SourceLine, TD, TH } from "@/components/market/parts";
import { ReadingState } from "@/components/market/reading-state";
import { ButtonLink } from "@/components/ui/button";
import { Flag } from "@/components/ui/flag";
import { PageHeader, Panel } from "@/components/ui/layout";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Profissões em alta" };
export const maxDuration = 120;

const Empty = () => <span className="text-fg-subtle">–</span>;
const Money = ({ fact }: { fact: Fact | null }) => (fact ? <span className="num">{formatFact(fact, { per: false })}</span> : <Empty />);

const PLACES = [
  { key: "br", code: "BR", name: "Brasil", per: "por mês" },
  { key: "us", code: "US", name: "Estados Unidos", per: "por ano" },
  { key: "gb", code: "GB", name: "Reino Unido", per: "por ano" },
  { key: "ca", code: "CA", name: "Canadá", per: "por hora" },
] as const satisfies readonly { key: keyof OccupationRow; code: string; name: string; per: string }[];

export default async function OccupationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireUser();
  const params = await searchParams;
  const now = new Date();
  const order = (one(params, "ordem") in OCCUPATION_ORDERS ? one(params, "ordem") : "crescimento") as OccupationOrder;
  const readiness = await marketReadiness(now);
  const rows = readiness.ready ? await occupationList(order, now) : [];
  const horizon = rows.find((r) => r.growth)?.growth?.period;
  const facts = rows.flatMap((r) => [r.growth, r.openings, r.us, r.gb, r.ca, r.br, r.open].filter((f) => f !== null));

  return (
    <>
      <PageHeader
        eyebrow="Inteligência"
        title="Profissões em alta"
        description="Profissões de tecnologia, com o crescimento previsto e quanto se ganha em cada lugar. Toque em uma para ver faixas de salário, formação e tecnologias."
        actions={
          <ButtonLink href="/inteligencia/fontes" variant="ghost">
            <BookOpenCheck aria-hidden /> Fontes e método
          </ButtonLink>
        }
      />
      <ReadingState readiness={readiness} />
      {rows.length ? (
        <>
          <LinkTabs
            label="Ordenar por"
            className="mb-5"
            items={Object.entries(OCCUPATION_ORDERS).map(([key, label]) => ({ href: key === "crescimento" ? "/inteligencia/profissoes" : `/inteligencia/profissoes?ordem=${key}`, label, active: key === order }))}
          />
          <Panel
            title="Profissões de tecnologia"
            description={`O crescimento é a projeção do governo dos Estados Unidos${horizon ? ` até ${horizon}` : ""}, a única por profissão que o Farol lê. Os salários são medianas brutas.`}
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-line lg:hidden">
              {rows.map((r) => (
                <li key={r.occupation.slug}>
                  <Link href={`/inteligencia/profissoes/${r.occupation.slug}`} className="flex flex-col gap-1.5 px-5 py-3.5 hover:bg-white/[0.02]">
                    <span className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-fg">{r.occupation.label}</span>
                      {r.growth ? <Change value={r.growth.value} className="text-[13px] text-fg" /> : null}
                    </span>
                    <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-muted">
                      {PLACES.map((p) => {
                        const fact = r[p.key];
                        return fact ? (
                          <span key={p.key} className="inline-flex items-center gap-1.5">
                            <Flag code={p.code} size="xs" />
                            <span className="num">{formatFact(fact, { per: false })}</span>
                            <span className="text-xs text-fg-subtle">{p.per.replace("por ", "/")}</span>
                          </span>
                        ) : null;
                      })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <table className="hidden w-full lg:table">
              <thead>
                <tr>
                  <th className={TH}>Profissão</th>
                  <th className={cn(TH, "text-right")}>Crescimento</th>
                  <th className={cn(TH, "text-right")}>Vagas por ano nos EUA</th>
                  {PLACES.map((p) => (
                    <th key={p.key} className={cn(TH, "text-right")}>
                      {p.name},
                      <br />
                      {p.per}
                    </th>
                  ))}
                  <th className={cn(TH, "text-right")}>Vagas lidas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line border-t border-line">
                {rows.map((r) => (
                  <tr key={r.occupation.slug} className="hover:bg-white/[0.02]">
                    <td className={TD}>
                      <Link href={`/inteligencia/profissoes/${r.occupation.slug}`} className="font-medium text-fg underline-offset-2 hover:underline">
                        {r.occupation.label}
                      </Link>
                    </td>
                    <td className={cn(TD, "text-right")}>{r.growth ? <Change value={r.growth.value} /> : <Empty />}</td>
                    <td className={cn(TD, "num text-right")}>{r.openings ? formatCount(r.openings.value) : <Empty />}</td>
                    {PLACES.map((p) => (
                      <td key={p.key} className={cn(TD, "text-right")}>
                        <Money fact={r[p.key]} />
                      </td>
                    ))}
                    <td className={cn(TD, "num text-right text-fg-muted")}>{r.open ? formatNumber(r.open.value) : <Empty />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <SourceLine
              className="border-t border-line px-5 py-3"
              facts={facts}
              now={now}
              note="Os países dividem as profissões de formas diferentes; a página de cada uma explica. No Brasil, o valor é o rendimento do Censo 2022, sem correção."
            />
          </Panel>
        </>
      ) : null}
    </>
  );
}
