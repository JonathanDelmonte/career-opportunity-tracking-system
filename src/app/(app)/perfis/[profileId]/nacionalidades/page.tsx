import type { Metadata } from "next";
import { CollectionSection } from "@/components/profiles/collection-section";
import { SectionHeader } from "@/components/profiles/section-header";
import { WorkRightsPanel } from "@/components/profiles/work-rights-panel";
import { getProfile } from "@/modules/profiles/loader";
import { workRightsFor } from "@/modules/profiles/derived";

export const metadata: Metadata = { title: "Nacionalidades e vistos" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const rights = workRightsFor(p);
  return (
    <div className="flex flex-col gap-10">
      <CollectionSection profileId={profileId} kind="nationality" />
      {rights.rights.length ? (
        <section aria-labelledby="h-direitos">
          <SectionHeader id="h-direitos" secondary title="Onde dá para trabalhar" description="Calculado pelas nacionalidades e pelos vistos desta página." />
          <WorkRightsPanel summary={rights} />
        </section>
      ) : null}
      <CollectionSection profileId={profileId} kind="workAuthorization" secondary />
    </div>
  );
}
