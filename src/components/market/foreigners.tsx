import type { WorkRight } from "@/modules/eligibility/work-rights";
import { inPlace, ofPlace } from "@/modules/market/countries";
import { FOREIGNERS_CHECKED, formatFloor, type ForeignerInfo, type WorkRoute } from "@/modules/market/foreigners";
import { Disclosure } from "@/components/ui/disclosure";
import { Panel } from "@/components/ui/layout";
import { LegalLinks } from "@/components/profiles/work-rights-panel";

const checked = FOREIGNERS_CHECKED.split("-").reverse().join("/");

function Route({ route }: { route: WorkRoute }) {
  return (
    <section className="flex flex-col gap-3 text-[13px] leading-relaxed">
      <h3 className="text-sm font-medium text-fg">{route.name}</h3>
      {route.floors.length ? (
        <dl className="flex flex-col divide-y divide-line border-y border-line">
          {route.floors.map((f) => (
            <div key={f.who} className="grid grid-cols-[10rem_minmax(0,1fr)] gap-3 py-2 max-sm:grid-cols-1 max-sm:gap-0">
              <dt className="num text-fg">{formatFloor(f)}</dt>
              <dd className="text-fg-muted">{f.who}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ul className="flex list-disc flex-col gap-1 pl-4 text-fg-muted marker:text-fg-subtle">
        {route.rules.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="text-xs text-fg-subtle">
        Fonte:{" "}
        <a href={route.url} target="_blank" rel="noopener noreferrer" className="text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg">
          {route.source}
        </a>
        , conferida em {checked}.
      </p>
    </section>
  );
}

/** Direito de trabalho do perfil no país e o que as páginas oficiais pedem de quem não tem. */
export function ForeignersPanel({ code, info, right, isMinor }: { code: string; info: ForeignerInfo | null; right: WorkRight | null; isMinor: boolean }) {
  const routes = info?.routes.length ? (
    <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-2">
      {info.routes.map((r) => (
        <Route key={r.name} route={r} />
      ))}
    </div>
  ) : null;
  return (
    <Panel
      title="Condições para profissionais estrangeiros"
      description={isMinor ? "As regras de visto de trabalho são para adultos. Servem para planejar, não para se candidatar agora." : "Regras das páginas oficiais. Mudam com frequência: confirme no endereço antes de decidir."}
    >
      <div className="flex flex-col gap-5 text-[13px] leading-relaxed">
        {right ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-fg">{right.explanation}</p>
            {right.formalities.length ? (
              <ul className="flex list-disc flex-col gap-1 pl-4 text-fg-muted marker:text-fg-subtle">
                {right.formalities.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : null}
            {right.legalBasis.length ? <LegalLinks items={right.legalBasis} /> : null}
          </div>
        ) : null}
        {routes && right?.status === "FULL" ? (
          <Disclosure title="Para quem precisa de visto" summary="Você não depende destas regras.">
            {routes}
          </Disclosure>
        ) : (
          routes
        )}
        {info && !info.routes.length ? <p className="text-fg-muted">O Farol ainda não resumiu as regras de visto {ofPlace(code)}. A página oficial tem as atuais.</p> : null}
        {info?.routes.some((r) => r.url === info.official.url) ? null : info ? (
          <p className="text-fg-muted">
            Página oficial:{" "}
            <a href={info.official.url} target="_blank" rel="noopener noreferrer" className="text-fg underline decoration-line-strong underline-offset-2 hover:decoration-white/50">
              {info.official.name}
            </a>
            .
          </p>
        ) : right ? null : (
          <p className="text-fg-muted">O Farol ainda não tem uma página oficial conferida sobre trabalho de estrangeiros {inPlace(code)}.</p>
        )}
      </div>
    </Panel>
  );
}
