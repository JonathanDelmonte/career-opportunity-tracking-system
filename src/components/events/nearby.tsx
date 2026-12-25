import Link from "@/components/ui/link";
import { CalendarSearch, ChevronRight } from "lucide-react";
import { countriesOf, placeCodeLabel, type EventCriteria } from "@/modules/events/criteria";
import type { EventView } from "@/modules/events/params";
import type { EventSearchResult, NearbySearch } from "@/modules/events/search";
import { EmptyState } from "@/components/ui/layout";

/** O que há em volta de uma busca: lugar maior, online, outras datas, e o que ficou de fora da lista. */

type LinkTo = (changes: Partial<EventView>) => string;

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;
const events = (n: number) => plural(n, "evento", "eventos");

const placeName = (n: NearbySearch) => (n.change.places?.length ? n.change.places.map(placeCodeLabel).join(", ") : "Qualquer lugar");

interface Row {
  key: string;
  label: string;
  detail: string | null;
  count: number;
  href: string;
}

function rowsOf(result: EventSearchResult, c: EventCriteria, linkTo: LinkTo): Row[] {
  const { hidden, nearby } = result;
  const themed = c.categories.length + c.keywords.length > 0;
  const here = [...c.cities, ...c.places.map(placeCodeLabel)].join(", ");
  const text = (n: NearbySearch): [string, string | null] => {
    switch (n.kind) {
      case "place":
        return [placeName(n), themed ? "mesmo assunto" : null];
      case "online":
        return ["Online", "de qualquer lugar"];
      case "price":
        return ["Qualquer preço", hidden.unknownPrice ? plural(hidden.unknownPrice, "não informa o preço", "não informam o preço") : null];
      case "date":
        return ["Outras datas", null];
      case "subject":
        return ["Outros assuntos", here || null];
    }
  };
  return [
    ...nearby.map((n): Row => {
      const [label, detail] = text(n);
      return { key: `${n.kind}-${label}`, label, detail, count: n.count, href: linkTo({ criteria: { ...c, ...n.change } }) };
    }),
    ...(hidden.uncategorized ? [{ key: "uncategorized", label: "Sem categoria", detail: "como encontros sociais", count: hidden.uncategorized, href: linkTo({ uncategorized: true }) }] : []),
    ...(hidden.dismissed ? [{ key: "dismissed", label: "Descartados por você", detail: null, count: hidden.dismissed, href: linkTo({ dismissed: true }) }] : []),
  ];
}

/** Lista vazia: diz por quê e o que dá para abrir no lugar. `reading`: há fonte ainda não lida para esta busca. */
export function NothingFound({ result, view, linkTo, reading }: { result: EventSearchResult; view: EventView; linkTo: LinkTo; reading: boolean }) {
  const c = view.criteria;
  const rows = rowsOf(result, c, linkTo);
  const countries = countriesOf(c);
  const beyond = "Procure também na web e nos sites de inscrição, logo abaixo.";
  return (
    <section aria-label="Resultado da busca" className="surface overflow-hidden">
      <EmptyState
        icon={<CalendarSearch />}
        title={reading ? "Nenhum evento até agora" : "Nenhum evento com estes filtros"}
        description={
          reading
            ? "Ainda há fontes sendo lidas para esta busca. A lista se atualiza sozinha."
            : countries.length === 1 && countries[0] === "BR"
              ? `As fontes abertas têm poucos eventos no Brasil. ${beyond}`
              : beyond
        }
      />
      {rows.length ? (
        <>
          <h2 className="border-t border-line bg-white/[0.02] px-4 py-2 text-xs font-medium text-fg-muted sm:px-5">Perto desta busca</h2>
          <ul className="divide-y divide-line border-t border-line">
            {rows.map((r) => (
              <li key={r.key}>
                <Link href={r.href} className="group flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm hover:bg-white/[0.02] sm:px-5">
                  <span className="min-w-0 flex-1 text-fg">
                    {r.label}
                    {r.detail ? <span className="text-[13px] text-fg-subtle"> · {r.detail}</span> : null}
                  </span>
                  <span className="num shrink-0 text-[13px] text-fg-muted">{events(r.count)}</span>
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** Abaixo de uma lista com eventos, o que ficou de fora dela. */
export function Hints({ result, view, linkTo }: { result: EventSearchResult; view: EventView; linkTo: LinkTo }) {
  const c = view.criteria;
  const { hidden, nearby } = result;
  const of = (kind: NearbySearch["kind"]) => nearby.filter((n) => n.kind === kind);
  const href = (n: NearbySearch) => linkTo({ criteria: { ...c, ...n.change } });
  const hints: { text: string; links: { label: string; href: string }[] }[] = [];
  if (of("place").length) hints.push({ text: "Num lugar maior:", links: of("place").map((n) => ({ label: `${placeName(n)} (${n.count.toLocaleString("pt-BR")})`, href: href(n) })) });
  for (const n of of("online")) hints.push({ text: `Online, há ${events(n.count)} com estes filtros, de qualquer lugar.`, links: [{ label: "Ver online", href: href(n) }] });
  for (const n of of("date")) hints.push({ text: `Em qualquer data, são ${events(n.count)}.`, links: [{ label: "Ver todas as datas", href: href(n) }] });
  if (hidden.unknownPrice) hints.push({ text: `${plural(hidden.unknownPrice, "evento não informa o preço e ficou de fora.", "eventos não informam o preço e ficaram de fora.")}`, links: [{ label: "Ver também", href: linkTo({ criteria: { ...c, freeOnly: false } }) }] });
  if (hidden.uncategorized) hints.push({ text: `${plural(hidden.uncategorized, "evento sem categoria não aparece", "eventos sem categoria não aparecem")}, como encontros sociais.`, links: [{ label: "Mostrar", href: linkTo({ uncategorized: true }) }] });
  if (hidden.dismissed) hints.push({ text: `Você tirou ${events(hidden.dismissed)} desta lista.`, links: [{ label: "Ver", href: linkTo({ dismissed: true }) }] });
  if (!hints.length) return null;
  return (
    <ul className="flex flex-col gap-1.5 px-1 text-[13px] text-fg-subtle">
      {hints.map((h) => (
        <li key={h.text}>
          {h.text}{" "}
          {h.links.map((l, i) => (
            <span key={l.label}>
              {i ? " · " : ""}
              <Link href={l.href} className="text-accent hover:underline">
                {l.label}
              </Link>
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
