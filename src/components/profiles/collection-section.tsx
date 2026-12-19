import type { CollectionKind } from "@/modules/profiles/fields";
import { getProfile } from "@/modules/profiles/loader";
import { presentCollection, skillOptions } from "@/modules/profiles/present";
import { translationLangsFor } from "@/modules/profiles/derived";
import { EntityManager, type Template } from "./entity-manager";

/** Uma lista do perfil (formação, experiências…) com os dados já carregados no servidor. */
export async function CollectionSection({
  profileId,
  kind,
  templates,
  secondary,
}: {
  profileId: string;
  kind: CollectionKind;
  templates?: Template[];
  secondary?: boolean;
}) {
  const p = await getProfile(profileId);
  return (
    <EntityManager
      kind={kind}
      profileId={p.id}
      items={presentCollection(kind, p)}
      skills={skillOptions(p)}
      translationLangs={translationLangsFor(p)}
      templates={templates}
      secondary={secondary}
    />
  );
}
