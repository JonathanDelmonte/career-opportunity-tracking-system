import type { Metadata } from "next";
import { getProfile } from "@/modules/profiles/loader";
import { toDateInput } from "@/lib/dates";
import { Panel } from "@/components/ui/layout";
import { PreferencesForm } from "@/components/profiles/profile-forms";

export const metadata: Metadata = { title: "Preferências" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const pr = p.preferences;
  const values = {
    desiredRoles: pr?.desiredRoles ?? [],
    desiredAreas: pr?.desiredAreas ?? [],
    workModes: pr?.workModes ?? [],
    contractTypes: pr?.contractTypes ?? [],
    openToRelocation: pr?.openToRelocation ?? false,
    relocationCountries: pr?.relocationCountries ?? [],
    availableFrom: toDateInput(pr?.availableFrom),
    weeklyHoursMax: pr?.weeklyHoursMax,
    availableShifts: pr?.availableShifts ?? [],
    salaryMin: pr?.salaryMin,
    salaryMax: pr?.salaryMax,
    salaryCurrency: pr?.salaryCurrency,
    salaryPeriod: pr?.salaryPeriod,
  };
  return (
    <Panel>
      <PreferencesForm profileId={p.id} values={values} isMinor={p.isMinor} />
    </Panel>
  );
}
