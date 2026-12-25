import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { ChevronLeft, Rss } from "lucide-react";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { AGENDAS_MAX, listAgendas } from "@/modules/events/agendas";
import { eventHref } from "@/modules/events/params";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";
import { AgendaActions, FollowAgendaForm } from "@/components/events/agendas";

export const metadata: Metadata = { title: "Agendas" };
export const maxDuration = 60;

const KINDS = { meetup: "Grupo do Meetup", luma: "Cidade do Luma", ics: "Calendário por endereço" } as const;

const ACCEPTED = [
  { what: "Grupo do Meetup", how: "o endereço da página do grupo, como meetup.com/nome-do-grupo" },
  { what: "Cidade do Luma", how: "como luma.com/saopaulo ou luma.com/rio" },
  { what: "Qualquer calendário .ics", how: "o de uma universidade, de uma comunidade ou o endereço iCal de um Google Agenda" },
];

export default async function AgendasPage() {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile) redirect("/perfis/novo");
  const agendas = await listAgendas(profile.id);
  const now = new Date();
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/eventos" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Eventos · {profile.label}
      </Link>
      <PageHeader
        title="Agendas"
        description="Grupos e calendários que você quer acompanhar. O Farol lê cada um algumas vezes por dia, e os eventos entram nas buscas e nas operações deste perfil."
      />
      <div className="flex flex-col gap-6">
        <Panel title="Acompanhar uma agenda">
          <div className="flex flex-col gap-5">
            {agendas.length >= AGENDAS_MAX ? <p className="text-[13px] text-fg-subtle">Este perfil já acompanha {AGENDAS_MAX} agendas, que é o limite.</p> : <FollowAgendaForm profileId={profile.id} />}
            <ul className="flex flex-col gap-1 border-t border-line pt-4 text-[13px] leading-relaxed text-fg-subtle">
              {ACCEPTED.map((a) => (
                <li key={a.what}>
                  <span className="text-fg-muted">{a.what}:</span> {a.how}.
                </li>
              ))}
            </ul>
          </div>
        </Panel>
        <section className="surface" aria-label="Agendas acompanhadas">
          {agendas.length ? (
            <ul className="divide-y divide-line">
              {agendas.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-fg">{a.label}</p>
                    <p className="text-[13px] text-fg-subtle">
                      {KINDS[a.kind]}
                      {a.hint ? (
                        <>
                          {" · "}
                          {a.href ? (
                            <a href={a.href} target="_blank" rel="noopener noreferrer nofollow" className="hover:text-fg hover:underline">
                              {a.hint}
                            </a>
                          ) : (
                            a.hint
                          )}
                        </>
                      ) : null}
                    </p>
                    <p className="mt-1 text-[13px] text-fg-muted">
                      {a.events ? (
                        <Link href={eventHref({ agenda: a.feedKey })} className="text-accent hover:underline">
                          {a.events === 1 ? "1 evento por vir" : `${a.events} eventos por vir`}
                        </Link>
                      ) : a.lastSuccessAt ? (
                        "Nenhum evento por vir"
                      ) : (
                        "Ainda não lida"
                      )}
                      {a.lastSuccessAt ? (
                        <span className="text-fg-subtle" title={formatDateTime(a.lastSuccessAt)}>
                          {" "}
                          · lida {formatRelative(a.lastSuccessAt, now)}
                        </span>
                      ) : null}
                    </p>
                    {a.error ? <p className="mt-1 text-[13px] text-warning">{a.error}</p> : null}
                  </div>
                  <AgendaActions agendaId={a.id} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Rss />} title="Nenhuma agenda acompanhada" description="Um grupo da sua cidade costuma trazer mais eventos perto de você do que as listas gerais." />
          )}
        </section>
      </div>
    </div>
  );
}
