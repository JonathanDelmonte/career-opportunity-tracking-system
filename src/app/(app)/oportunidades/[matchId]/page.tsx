import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ClipboardPaste, ExternalLink, Info, Scale, ShieldAlert, TriangleAlert } from "lucide-react";
import { formatDay, formatDeadline, formatRelative } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { lacksAdText } from "@/modules/opportunities/ad-text";
import { getMatch } from "@/modules/opportunities/service";
import {
  ELIGIBILITY_HELP,
  ELIGIBILITY_LABELS,
  ELIGIBILITY_TONES,
  RESTRICTION_LABELS,
  attributionFor,
  contractAndLevel,
  formatSalary,
  placeLabel,
  requiredLanguageLabel,
  schoolingText,
  scopeLabel,
  sourceName,
  workModeLabel,
} from "@/modules/opportunities/present";
import { STAGE_LABELS, STAGE_TONES } from "@/modules/applications/stages";
import { NotFoundError } from "@/modules/profiles/access";
import { SOURCE_INFO, type SourceInfo } from "@/modules/sources/registry";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { DefinitionList, Notice, Panel } from "@/components/ui/layout";
import { OpenApplication, StartApplication } from "@/components/applications/start-button";
import { AdTextButton, AdTextPanel } from "@/components/opportunities/ad-text";
import { MatchActions } from "@/components/opportunities/match-actions";
import { MatchAi } from "@/components/ai/match-ai";

export const metadata: Metadata = { title: "Vaga" };
// As tarefas de IA e a leitura das perguntas pedidas nesta página rodam logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

/** Algumas fontes não dizem quando uma vaga fecha. Depois deste tempo sem vê-la, a tela avisa. */
const UNSEEN_DAYS = 14;

const CHECK_TONES = { ELIGIBLE: "text-success", CONDITIONAL: "text-warning", UNKNOWN: "text-fg-subtle", INELIGIBLE: "text-danger" } as const;

export default async function OpportunityPage({ params, searchParams }: { params: Promise<{ matchId: string }>; searchParams: Promise<{ registrada?: string }> }) {
  const [{ matchId }, { registrada }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  let match;
  try {
    match = await getMatch(user.id, matchId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const o = match.opportunity;
  const now = new Date();
  const status = (match.eligibilityStatus ?? "UNKNOWN") as keyof typeof ELIGIBILITY_LABELS;
  const attribution = attributionFor(o);
  const salary = formatSalary(o);
  const { contract, level, repeated } = contractAndLevel(o);
  const info = (SOURCE_INFO as Record<string, SourceInfo | undefined>)[o.source];
  // De uma vaga encerrada não há mais o que copiar.
  const incomplete = !match.adText && !o.closedAt && lacksAdText(o);

  const details = [
    { label: "Local", value: placeLabel(o) },
    ...(o.workMode === "REMOTE" ? [{ label: "Aceita pessoas de", value: o.remoteScope.length ? scopeLabel(o.remoteScope) : "Não informado pela empresa" }] : []),
    { label: "Modalidade", value: workModeLabel(o.workMode) ?? "Não informada" },
    { label: "Contrato", value: contract ?? o.employmentText ?? "Não informado" },
    ...(o.employmentText && o.contractType ? [{ label: "Jornada", value: o.employmentText }] : []),
    ...(repeated ? [] : [{ label: "Nível", value: level ?? "Não identificado" }]),
    { label: "Salário", value: salary ?? "Não informado" },
    { label: "Idioma do anúncio", value: o.language ? languageName(o.language) : "Não identificado" },
    ...(o.requiredLanguages.length ? [{ label: "Idiomas pedidos", value: o.requiredLanguages.map(requiredLanguageLabel).join(", ") }] : []),
    ...(o.schooling.length ? [{ label: "Escolaridade pedida", value: schoolingText(o.schooling) }] : []),
    ...(o.restrictions.length ? [{ label: "Exigências do anúncio", value: o.restrictions.map((r) => RESTRICTION_LABELS[r] ?? r).join(", ") }] : []),
    {
      label: "Patrocínio de visto",
      value: o.visaSponsorship === true ? "Oferecido" : o.visaSponsorship === false ? "Não oferecido" : "Não mencionado",
    },
    ...(o.postedAt ? [{ label: "Publicada", value: `${formatDay(o.postedAt)} (${formatRelative(o.postedAt, now)})` }] : []),
    ...(o.expiresAt ? [{ label: "Inscrições até", value: formatDeadline(o.expiresAt) }] : []),
    { label: "Encontrada", value: `${formatDay(match.firstMatchedAt)}${match.operations.length ? ` por ${match.operations.map((op) => op.name).join(", ")}` : ""}` },
  ];

  return (
    <AdTextPanel profileId={match.profileId} matchId={match.id} text={match.adText}>
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        <div>
          <Link href="/oportunidades" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Oportunidades · {match.profile.label}
          </Link>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{o.title}</h1>
              <p className="mt-1.5 text-sm text-fg-muted">
                {o.company ?? "Empresa não informada"} · {placeLabel(o)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <a href={o.url} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary")}>
                Abrir a vaga <ExternalLink aria-hidden />
              </a>
              {match.application ? (
                <OpenApplication application={match.application} size="md" variant="accent" />
              ) : (
                <StartApplication profileId={match.profileId} matchId={match.id} variant={o.closedAt || status === "INELIGIBLE" ? "secondary" : "accent"} />
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-fg-subtle">
              {attribution.href ? (
                <a href={attribution.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-fg">
                  {attribution.text} <ExternalLink className="size-3" aria-hidden />
                </a>
              ) : (
                attribution.text
              )}
              {info?.site && o.source !== "link" && o.source !== "email" ? (
                <>
                  {" · "}
                  <a href={info.site} target="_blank" rel="noopener noreferrer" className="hover:text-fg">
                    {new URL(info.site).hostname.replace(/^www\./, "")}
                  </a>
                </>
              ) : null}
            </p>
            {match.application ? (
              <Badge tone={STAGE_TONES[match.application.stage]}>{STAGE_LABELS[match.application.stage]}</Badge>
            ) : (
              <MatchActions profileId={match.profileId} matchId={match.id} status={match.status} />
            )}
          </div>
        </div>

        {registrada === "1" ? <Notice tone="success">Vaga registrada e salva neste perfil.</Notice> : null}
        {registrada === "existente" ? (
          <Notice tone="success">Esta vaga já estava no Farol (chegou por um alerta, um link anterior ou uma fonte pública) e agora está salva neste perfil.</Notice>
        ) : null}
        {registrada === "sem-dados" ? (
          <Notice tone="warning" icon={<Info />}>
            Vaga registrada com os dados que você informou. A página não pôde ser lida automaticamente, então o resto ficou em branco.
          </Notice>
        ) : null}
        {o.closedAt ? (
          <Notice tone="warning" icon={<TriangleAlert />} title="A vaga saiu da fonte">
            Ela deixou de aparecer em {sourceName(o.source)} em {formatDay(o.closedAt)}: pode ter sido preenchida ou encerrada. Confira no site antes de se candidatar.
          </Notice>
        ) : info && info.kind !== "private" && now.getTime() - o.lastSeenAt.getTime() > UNSEEN_DAYS * 86_400_000 ? (
          <Notice tone="warning" icon={<Info />}>
            O Farol não vê esta vaga em {sourceName(o.source)} desde {formatDay(o.lastSeenAt)}, e essa fonte não avisa quando uma vaga fecha. Confira no site se ela continua aberta.
          </Notice>
        ) : null}

        <Panel
          title={`Elegibilidade para ${match.profile.label}`}
          description="Calculada com os dados reais do perfil e com o que o anúncio declara. Não substitui a leitura do anúncio."
          actions={<Badge tone={ELIGIBILITY_TONES[status]}>{ELIGIBILITY_LABELS[status]}</Badge>}
        >
          {match.eligibility ? (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-fg">{match.eligibility.summary || ELIGIBILITY_HELP[status]}</p>
              {match.eligibility.needsGuardian ? (
                <Notice tone="accent" icon={<ShieldAlert />}>
                  Por ser menor de idade, a candidatura e o contrato precisam da participação do responsável legal.
                </Notice>
              ) : null}
              <ul className="flex flex-col divide-y divide-line">
                {match.eligibility.checks.map((c, i) => (
                  <li key={i} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                    <span className="flex items-center gap-2">
                      <span className={`text-[13px] font-medium ${CHECK_TONES[c.status]}`}>{ELIGIBILITY_LABELS[c.status]}</span>
                      <span className="text-[13px] text-fg">{c.title}</span>
                    </span>
                    <span className="text-[13px] leading-relaxed text-fg-muted">{c.detail}</span>
                    {c.legalBasis.length ? (
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
                        <Scale className="size-3.5" aria-hidden />
                        {c.legalBasis.map((l) =>
                          l.url ? (
                            <a key={l.id} href={l.url} target="_blank" rel="noopener noreferrer" className="hover:text-fg hover:underline">
                              {l.label}
                            </a>
                          ) : (
                            <span key={l.id}>{l.label}</span>
                          ),
                        )}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[13px] text-fg-subtle">Ainda não avaliada.</p>
          )}
        </Panel>

        {incomplete ? (
          <Notice tone="accent" icon={<ClipboardPaste />} title={o.description ? "Esta vaga chegou só com um resumo" : "Esta vaga chegou sem a descrição"}>
            <p>Abra a vaga, copie a descrição e cole aqui. A elegibilidade, a análise com IA, o currículo e a carta passam a considerar o anúncio inteiro.</p>
            <div className="mt-2">
              <AdTextButton />
            </div>
          </Notice>
        ) : null}

        <MatchAi userId={user.id} matchId={match.id} profileId={match.profileId} adLanguage={o.language} />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <Panel title="Detalhes">
            <DefinitionList items={details} />
          </Panel>
          <Panel
            title="Descrição"
            description={
              match.adTextAt
                ? `Texto que você colou em ${formatDay(match.adTextAt)}. Só aparece neste perfil.`
                : o.description
                  ? "Texto do anúncio como a fonte publicou (pode estar resumido). A versão completa está no site da vaga."
                  : undefined
            }
            actions={incomplete ? undefined : <AdTextButton variant="ghost" />}
          >
            {o.description ? (
              <div className="max-h-[32rem] overflow-y-auto whitespace-pre-line break-words text-[13px] leading-relaxed text-fg-muted">{o.description}</div>
            ) : (
              <p className="text-[13px] text-fg-subtle">A fonte não enviou a descrição. Abra a vaga para ler o anúncio completo.</p>
            )}
          </Panel>
        </div>

        {match.duplicates.length ? (
          <Panel title="Também publicada em" description="A mesma vaga apareceu em outras fontes; aqui ela aparece uma vez só." bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {match.duplicates.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]">
                  <span className="min-w-0">
                    <span className="text-fg">{sourceName(d.source)}</span>
                    <span className="block truncate text-xs text-fg-subtle">
                      {d.title}
                      {d.closedAt ? " · encerrada" : ""}
                    </span>
                  </span>
                  <a href={d.sourceUrl ?? d.url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost", "sm")}>
                    Abrir <ExternalLink aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </AdTextPanel>
  );
}
