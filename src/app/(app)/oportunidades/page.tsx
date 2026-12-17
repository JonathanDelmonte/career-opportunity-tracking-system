import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Oportunidades" };

export default function OpportunitiesPage() {
  return <ModuleUnavailable moduleKey="opportunities" eyebrow="Oportunidades" title="Oportunidades" />;
}
