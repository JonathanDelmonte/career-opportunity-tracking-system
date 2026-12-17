import type { Metadata } from "next";
import { Briefcase } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";

export const metadata: Metadata = { title: "Experiências" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return <CollectionSection profileId={profileId} kind="experience" icon={<Briefcase />} />;
}
