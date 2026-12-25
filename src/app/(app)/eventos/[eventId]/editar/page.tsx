import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { CATEGORY_OPTIONS } from "@/modules/events/categories";
import { formFromEvent } from "@/modules/events/event-form";
import { ownEvent } from "@/modules/events/private";
import { profileTimeZone } from "@/modules/events/settings";
import { NotFoundError } from "@/modules/profiles/access";
import { PageHeader } from "@/components/ui/layout";
import { EventPageForm } from "@/components/events/event-form";

export const metadata: Metadata = { title: "Editar evento" };

export default async function EditEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const [{ eventId }, user] = await Promise.all([params, requireUser()]);
  let event;
  try {
    event = await ownEvent(user.id, eventId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const profileId = event.ownerProfileId!;
  return (
    <div className="mx-auto max-w-3xl">
      <Link href={`/eventos/${event.id}`} className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> Voltar ao evento
      </Link>
      <PageHeader title="Editar evento" description={event.source === "link" ? "O que você mudar aqui continua valendo, a não ser que a página oficial mude depois." : undefined} />
      <EventPageForm profileId={profileId} eventId={event.id} values={formFromEvent(event, await profileTimeZone(profileId))} options={{ themes: CATEGORY_OPTIONS.themes.map(({ value, label }) => ({ value, label })), types: CATEGORY_OPTIONS.types.map(({ value, label }) => ({ value, label })) }} />
    </div>
  );
}
