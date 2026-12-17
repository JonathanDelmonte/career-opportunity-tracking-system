import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Calendário" };

export default function CalendarPage() {
  return <ModuleUnavailable moduleKey="events" eyebrow="Eventos" title="Calendário" />;
}
