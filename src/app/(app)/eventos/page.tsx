import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Descobrir eventos" };

export default function EventsPage() {
  return <ModuleUnavailable moduleKey="events" eyebrow="Eventos" title="Descobrir eventos" />;
}
