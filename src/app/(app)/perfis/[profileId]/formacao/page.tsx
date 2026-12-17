import type { Metadata } from "next";
import { GraduationCap } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";

export const metadata: Metadata = { title: "Formação" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return <CollectionSection profileId={profileId} kind="education" icon={<GraduationCap />} />;
}
