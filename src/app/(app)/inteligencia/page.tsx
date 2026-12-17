import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Mercado e países" };

export default function IntelligencePage() {
  return <ModuleUnavailable moduleKey="intelligence" eyebrow="Inteligência" title="Mercado e países" />;
}
