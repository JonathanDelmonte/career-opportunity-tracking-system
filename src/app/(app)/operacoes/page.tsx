import type { Metadata } from "next";
import { ModuleUnavailable } from "@/components/platform/module-unavailable";

export const metadata: Metadata = { title: "Operações" };

export default function OperationsPage() {
  return <ModuleUnavailable moduleKey="operations" eyebrow="Operações" title="Operações" />;
}
