import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { CATEGORY_OPTIONS } from "@/modules/events/categories";
import { EMPTY_EVENT_FORM } from "@/modules/events/event-form";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { PageHeader } from "@/components/ui/layout";
import { EventPageForm } from "@/components/events/event-form";

export const metadata: Metadata = { title: "Cadastrar evento" };

export default async function NewEventPage({ searchParams }: { searchParams: Promise<{ data?: string }> }) {
  const [{ data }, user] = await Promise.all([searchParams, requireUser()]);
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile) redirect("/perfis/novo");
  // No calendário, "cadastrar neste dia" já traz a data.
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(data ?? "") ? data! : "";
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/eventos/calendario" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Calendário · {profile.label}
      </Link>
      <PageHeader title="Cadastrar evento" description="Para um evento que você ficou sabendo por fora. Ele entra no calendário, com os lembretes, e só este perfil vê. Se tiver o link, “Registrar por link” preenche sozinho." />
      <EventPageForm profileId={profile.id} values={{ ...EMPTY_EVENT_FORM, startDate }} options={{ themes: CATEGORY_OPTIONS.themes.map(({ value, label }) => ({ value, label })), types: CATEGORY_OPTIONS.types.map(({ value, label }) => ({ value, label })) }} />
    </div>
  );
}
