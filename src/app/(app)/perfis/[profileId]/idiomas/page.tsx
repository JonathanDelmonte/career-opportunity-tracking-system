import type { Metadata } from "next";
import { Languages } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";

export const metadata: Metadata = { title: "Idiomas" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return <CollectionSection profileId={profileId} kind="language" icon={<Languages />} />;
}
