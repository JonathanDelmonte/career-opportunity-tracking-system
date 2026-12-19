import type { Metadata } from "next";
import { CollectionSection } from "@/components/profiles/collection-section";

export const metadata: Metadata = { title: "Certificações e cursos" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return <CollectionSection profileId={profileId} kind="certification" />;
}
