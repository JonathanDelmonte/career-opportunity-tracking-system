import type { Metadata } from "next";
import { Target } from "lucide-react";
import { CollectionSection } from "@/components/profiles/collection-section";
import { SKILL_STATUS_HELP, SKILL_STATUS_LABELS } from "@/modules/profiles/labels";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Competências" };

const TONES = { PROVEN: "success", PRACTICED: "blue", LEARNING: "warning" } as const;

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  return (
    <CollectionSection
      profileId={profileId}
      kind="skill"
      icon={<Target />}
      intro={
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          {(Object.keys(SKILL_STATUS_LABELS) as (keyof typeof SKILL_STATUS_LABELS)[]).map((k) => (
            <div key={k} className="rounded-xl border border-line bg-ink-900 p-3.5">
              <Badge tone={TONES[k]}>{SKILL_STATUS_LABELS[k]}</Badge>
              <p className="mt-2 text-xs leading-relaxed text-fg-muted">{SKILL_STATUS_HELP[k]}</p>
            </div>
          ))}
        </div>
      }
    />
  );
}
