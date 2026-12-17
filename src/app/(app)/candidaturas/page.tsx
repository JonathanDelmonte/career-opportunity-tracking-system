import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Candidaturas" };

export default function ApplicationsPage() {
  return <ModuleUnavailable moduleKey="applications" eyebrow="Oportunidades" />;
}
