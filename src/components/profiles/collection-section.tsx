import type { ReactNode } from "react";
import { COLLECTIONS, type CollectionKind } from "@/modules/profiles/fields";
import { getProfile } from "@/modules/profiles/loader";
import { presentCollection, skillOptions } from "@/modules/profiles/present";
import { translationLangsFor } from "@/modules/profiles/derived";
import { EntityManager } from "./entity-manager";

export async function CollectionSection({
  profileId,
  kind,
  icon,
  intro,
  prefill,
  heading = true,
}: {
  profileId: string;
  kind: CollectionKind;
  icon?: ReactNode;
  intro?: ReactNode;
  prefill?: { label: string; values: Record<string, unknown> }[];
  heading?: boolean;
}) {
  const p = await getProfile(profileId);
  const spec = COLLECTIONS[kind];
  return (
    <section aria-labelledby={`h-${kind}`}>
      {heading ? (
        <div className="mb-4">
          <h2 id={`h-${kind}`} className="text-base font-semibold tracking-tight text-fg">
            {spec.title}
          </h2>
          <p className="mt-0.5 max-w-3xl text-[13px] leading-relaxed text-fg-subtle">{spec.description}</p>
        </div>
      ) : null}
      {intro}
      <EntityManager
        kind={kind}
        profileId={p.id}
        items={presentCollection(kind, p)}
        skills={skillOptions(p)}
        translationLangs={translationLangsFor(p)}
        emptyIcon={icon}
        prefill={prefill}
      />
    </section>
  );
}
