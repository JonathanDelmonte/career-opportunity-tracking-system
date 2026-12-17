import type { Metadata } from "next";
import { FolderGit2 } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";

export const metadata: Metadata = { title: "Projetos" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return <CollectionSection profileId={profileId} kind="project" icon={<FolderGit2 />} />;
}
