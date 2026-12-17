import type { Metadata } from "next";
import { Flag, KeyRound } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";
import { WorkRightsPanel } from "@/components/profiles/work-rights-panel";
import { getProfile } from "@/modules/profiles/loader";
import { workRightsFor } from "@/modules/profiles/derived";
import { Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Nacionalidades e direitos de trabalho" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-10">
        <CollectionSection profileId={profileId} kind="nationality" icon={<Flag />} />
        <CollectionSection profileId={profileId} kind="workAuthorization" icon={<KeyRound />} />
      </div>
      <div>
        <Panel title="Onde pode trabalhar" description="Calculado automaticamente a partir dos dados ao lado." className="lg:sticky lg:top-6">
          <WorkRightsPanel summary={workRightsFor(p)} />
        </Panel>
      </div>
    </div>
  );
}
